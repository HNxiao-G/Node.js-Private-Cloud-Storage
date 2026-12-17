#!/usr/bin/env node
// 云盘存储感知 - 定期清理临时文件
// 用法: node cleanup.js [--max-age-hours=24] [--dry-run]

const fs = require('fs');
const path = require('path');
const os = require('os');

const TMPDIR = process.env.TMPDIR || '/tmp';
const MAX_AGE_MS = (parseInt(process.env.MAX_AGE_HOURS) || 6) * 3600 * 1000;
const DRY_RUN = process.argv.includes('--dry-run');
const NOW = Date.now();

const PREFIXES = ['cloud_', 'cloudzip_'];
let cleaned = 0, freed = 0, errors = 0;

console.log(`🧹 存储感知扫描 ${new Date().toISOString().slice(0,19)}`);
console.log(`   扫描目录: ${TMPDIR}  最大保留: ${MAX_AGE_MS/3600000}h  模式: ${DRY_RUN?'预览':'清理'}`);

try {
  for (let f of fs.readdirSync(TMPDIR)) {
    let matched = PREFIXES.some(p => f.startsWith(p));
    if (!matched) continue;
    
    let fp = path.join(TMPDIR, f);
    try {
      let stat = fs.statSync(fp);
      let age = NOW - stat.mtimeMs;
      
      if (age > MAX_AGE_MS) {
        if (DRY_RUN) {
          console.log(`   [预览] ${f} (${(stat.size/1024/1024).toFixed(1)}MB, ${(age/3600000).toFixed(1)}h前)`);
        } else {
          fs.unlinkSync(fp);
          let mb = stat.size / 1024 / 1024;
          console.log(`   🗑️  ${f} (${mb.toFixed(1)}MB, ${(age/3600000).toFixed(1)}h前)`);
        }
        cleaned++;
        freed += stat.size;
      }
    } catch (e) {
      console.error(`   ⚠️  ${f}: ${e.message}`);
      errors++;
    }
  }
} catch (e) {
  console.error(`❌ 读取目录失败: ${e.message}`);
  process.exit(1);
}

let freedMB = (freed / 1024 / 1024).toFixed(1);
console.log(`📊 ${DRY_RUN?'预览':'清理'}完成: ${cleaned}个文件, ${freedMB}MB, ${errors}个错误`);

// 磁盘空间报告
try {
  let cp = require('child_process');
  let out = cp.execSync('df -B1 /',{timeout:3000,encoding:'utf8'});
  let m = out.split('\n')[1]?.trim().split(/\s+/);
  if (m && m.length>=4) {
    let total = parseInt(m[1]), used = parseInt(m[2]), avail = parseInt(m[3]);
    let pct = (used/total*100).toFixed(1);
    console.log(`💾 磁盘: ${(used/1024/1024/1024).toFixed(1)}G/${(total/1024/1024/1024).toFixed(1)}G (${pct}%)`);
    if (parseFloat(pct) > 90) console.log('⚠️  磁盘使用率超过90%！');
  }
} catch (e) {}

process.exit(errors > 0 ? 1 : 0);
