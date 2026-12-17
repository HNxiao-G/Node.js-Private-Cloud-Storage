#!/usr/bin/env node
'use strict';

// 入口保持稳定：安装目录中的 server.js 可以单独替换，
// 具体实现位于 ./server/ 目录（配置、鉴权、路由、静态资源）。
require('./server/index.js');
