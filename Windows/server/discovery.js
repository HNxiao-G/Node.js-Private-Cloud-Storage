'use strict';

const dgram = require('dgram');
const { buildServerInfo, isPrivateIpv4, normalizeAddress } = require('./network');

function startDiscovery(cfg) {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let bound = false;

  socket.on('message', (message, rinfo) => {
    let request;
    try {
      request = JSON.parse(message.toString('utf8'));
    } catch (e) {
      return;
    }
    if (!request || request.app !== 'FIGCloud' || request.action !== 'discover') return;

    const source = normalizeAddress(rinfo.address);
    if (!isPrivateIpv4(source)) return;

    const info = buildServerInfo(cfg, {
      includeInternal: true,
      overrideInternal: `http://${source}:${cfg.port}`,
    });
    const payload = Buffer.from(JSON.stringify(info), 'utf8');
    try {
      socket.send(payload, rinfo.port, rinfo.address, () => {});
    } catch (e) {}
  });

  socket.on('error', (error) => {
    console.warn(`[发现服务] UDP 服务异常：${error.message}`);
    if (!bound) {
      try { socket.close(); } catch (e) {}
    }
  });

  try {
    socket.bind(cfg.discoveryPort, '0.0.0.0', () => {
      bound = true;
      console.log(`  自动发现: UDP ${cfg.discoveryPort}`);
    });
  } catch (error) {
    console.warn(`[发现服务] 无法监听 UDP ${cfg.discoveryPort}：${error.message}`);
  }

  return socket;
}

module.exports = { startDiscovery };
