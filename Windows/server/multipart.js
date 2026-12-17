'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
const BUFFER_SIZE = 65536;

function tmpName() {
  return path.join(os.tmpdir(), `cloud_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.tmp`);
}

function parseMultipart(req, callback) {
  const contentType = req.headers['content-type'] || '';
  const boundaryMatch = contentType.match(/boundary=([^;]+)/);
  if (!boundaryMatch) {
    callback(new Error('请求格式错误（缺少 boundary）'));
    return;
  }

  const boundary = boundaryMatch[1].replace(/^"|"$/g, '');
  const firstBoundary = Buffer.from('--' + boundary);
  const partBoundary = Buffer.from('\r\n--' + boundary);
  const finalBoundary = Buffer.from('\r\n--' + boundary + '--');
  const headerEnd = Buffer.from('\r\n\r\n');

  let buffer = Buffer.alloc(0);
  let state = 0; // 0=查找边界 1=解析头 2=读取内容 3=结束
  let current = null;
  const parts = [];
  let totalBytes = 0;
  let finished = false;

  function done(error) {
    if (finished) return;
    finished = true;
    if (error) {
      for (const part of parts) {
        if (part.tmpPath) {
          try { fs.unlinkSync(part.tmpPath); } catch (e) {}
        }
      }
    }
    callback(error, parts);
  }

  function closeCurrent() {
    if (current && current.fd != null) {
      try { fs.closeSync(current.fd); } catch (e) {}
      current.fd = null;
      current.tmpWritten = true;
    }
  }

  function step() {
    for (let guard = 0; guard < 500 && state !== 3; guard += 1) {
      if (state === 0) {
        const index = buffer.indexOf(firstBoundary);
        if (index < 0) break;
        buffer = buffer.subarray(index + firstBoundary.length);
        if (buffer[0] === 13 && buffer[1] === 10) buffer = buffer.subarray(2);
        state = 1;
      }

      if (state === 1) {
        const index = buffer.indexOf(headerEnd);
        if (index < 0) break;
        const header = buffer.subarray(0, index).toString('utf8');
        buffer = buffer.subarray(index + 4);
        const disposition = header.match(/Content-Disposition:\s*form-data;\s*name="([^"]*)"(?:;\s*filename="([^"]*)")?/i);
        const filename = disposition ? (disposition[2] || '') : '';
        current = {
          name: disposition ? disposition[1] : '',
          filename,
          chunks: [],
          fd: null,
          tmpPath: null,
          tmpWritten: false,
        };
        parts.push(current);
        if (filename) {
          current.tmpPath = tmpName();
          try {
            current.fd = fs.openSync(current.tmpPath, 'w');
          } catch (e) {
            current.fd = null;
          }
        }
        state = 2;
      }

      if (state === 2) {
        const normalIndex = buffer.indexOf(partBoundary);
        const finalIndex = buffer.indexOf(finalBoundary);
        let cut = -1;
        let isFinal = false;
        if (normalIndex >= 0 && (finalIndex < 0 || normalIndex < finalIndex)) {
          cut = normalIndex;
        } else if (finalIndex >= 0) {
          cut = finalIndex;
          isFinal = true;
        }

        if (cut < 0) {
          if (current && current.fd != null) {
            try { fs.writeSync(current.fd, buffer); } catch (e) {}
            buffer = Buffer.alloc(0);
          } else if (current && current.chunks) {
            current.chunks.push(Buffer.from(buffer));
            buffer = Buffer.alloc(0);
          } else {
            buffer = Buffer.alloc(0);
          }
          break;
        }

        if (cut > 0 && current) {
          const slice = buffer.subarray(0, cut);
          if (current.fd != null) {
            try { fs.writeSync(current.fd, slice); } catch (e) {}
          } else if (current.chunks) {
            current.chunks.push(Buffer.from(slice));
          }
        }

        buffer = buffer.subarray(cut);
        if (isFinal) {
          closeCurrent();
          state = 3;
          break;
        }

        if (buffer.length >= partBoundary.length && buffer.subarray(0, partBoundary.length).equals(partBoundary)) {
          buffer = buffer.subarray(partBoundary.length);
        }
        if (buffer[0] === 13 && buffer[1] === 10) buffer = buffer.subarray(2);
        closeCurrent();
        state = 1;
      }
    }

    if (buffer.length > BUFFER_SIZE * 4) {
      buffer = buffer.subarray(buffer.length - BUFFER_SIZE);
    }
  }

  req.on('data', (chunk) => {
    if (finished) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_UPLOAD) {
      done(new Error('上传超过 2GB 限制'));
      try { req.destroy(); } catch (e) {}
      return;
    }
    buffer = Buffer.concat([buffer, chunk]);
    step();
  });

  req.on('end', () => {
    if (finished) return;
    if (state === 2 && current && buffer.length > 0) {
      if (current.fd != null) {
        try { fs.writeSync(current.fd, buffer); } catch (e) {}
      } else if (current.chunks) {
        current.chunks.push(Buffer.from(buffer));
      }
    }
    buffer = Buffer.alloc(0);
    closeCurrent();
    for (const part of parts) {
      if (part.tmpPath && part.tmpWritten) {
        part.chunks = null;
      } else if (part.chunks && part.chunks.length) {
        part.data = Buffer.concat(part.chunks);
        part.chunks = null;
      } else if (part.chunks) {
        part.data = Buffer.alloc(0);
        part.chunks = null;
      }
    }
    done(null);
  });

  req.on('error', (error) => {
    closeCurrent();
    done(error);
  });
}

module.exports = { parseMultipart, MAX_UPLOAD };
