#!/bin/bash
# 端到端测试：用独立测试根目录，不碰真实云盘数据
set -e
BASE=/home/hn/.openclaw/workspace/clouddrive

# 1. 杀掉旧的 8081 测试服务（不动 8080 正式服务）
fuser -k 8081/tcp 2>/dev/null || true
sleep 1

# 2. 准备测试环境
rm -rf /tmp/testroot /tmp/testcloud
mkdir -p /tmp/testroot
echo '{"test":"123456","user2":"abcdef"}' > /tmp/testroot/.users.json
mkdir -p /tmp/testcloud

# 3. 启动
cd $BASE
CLOUD_PORT=8081 CLOUD_ROOT=/tmp/testroot CLOUD_ADMIN=test TMPDIR=/tmp/testcloud nohup node server.js > /tmp/testcloud/server.log 2>&1 &
sleep 2

echo "========== 测试开始 =========="

# 4. 服务导航
echo "--- [1] 服务导航 / ---"
curl -s -o /dev/null -w "HTTP %{http_code}\n" http://127.0.0.1:8081/

# 5. 未登录访问主页 → 应返回登录页
echo "--- [2] 未登录访问主页 → 登录页 ---"
curl -s http://127.0.0.1:8081/FIG%20cloud%20drive/ | grep -o 'FIG 云盘' | head -1

# 6. 未登录访问 API → 401
echo "--- [3] 未登录 API → 401 ---"
curl -s -o /dev/null -w "HTTP %{http_code}\n" http://127.0.0.1:8081/api/ls

# 7. 登录（正确密码）
echo "--- [4] 登录(正确密码) ---"
curl -s -i -c /tmp/testcloud/cookies.txt -X POST http://127.0.0.1:8081/FIG%20cloud%20drive/login \
  -d 'user=test&password=123456' | grep -E 'HTTP|Location' | head -2

# 8. 登录（错误密码）
echo "--- [5] 登录(错误密码) → 应显示错误 ---"
curl -s -X POST http://127.0.0.1:8081/FIG%20cloud%20drive/login \
  -d 'user=test&password=wrong' | grep -o '用户名或密码错误'

# 9. 登录后访问主页
echo "--- [6] 登录后主页 ---"
curl -s -b /tmp/testcloud/cookies.txt http://127.0.0.1:8081/FIG%20cloud%20drive/ | grep -oE 'FIG 云盘|暂无文件' | head -2

# 10. 登录后 API 列表
echo "--- [7] 登录后 /api/ls ---"
curl -s -b /tmp/testcloud/cookies.txt 'http://127.0.0.1:8081/api/ls?path=/' | head -c 200
echo ""

# 11. 创建文件夹
echo "--- [8] 创建文件夹 mkdir ---"
curl -s -b /tmp/testcloud/cookies.txt -X POST http://127.0.0.1:8081/api/mkdir \
  -H 'Content-Type: application/json' -d '{"path":"/","name":"测试目录"}'
echo ""

# 12. 验证文件夹创建成功（文件系统层面）
echo "--- [9] 验证文件系统 ---"
ls -la /tmp/testroot/test/ 2>/dev/null || echo "test 用户目录不存在"

# 13. WebDAV PROPFIND
echo "--- [10] WebDAV PROPFIND ---"
curl -s -u test:123456 -X PROPFIND http://127.0.0.1:8081/dav/ -H 'Depth: 0' | head -c 150
echo ""

echo "========== 测试结束 =========="
