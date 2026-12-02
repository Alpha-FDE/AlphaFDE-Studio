#!/bin/bash
# ==============================================================================
# 云谷中心 · 每日服务雷达自动清洗 Cron 任务包装脚本
#
# 触发时机：每日早间 08:00（由系统 crontab 调用，容器不自动调度）
# 运行逻辑：调用外部清洗管线 pipeline_policy_radar.py，并把结果写入审计日志
#
# 重要：pipeline_policy_radar.py 未随本仓库提供。本仓库只包含 TypeScript 运行时，
# 首次启动时从 static_db.json 播种 SQLite 运行库，不执行任何定时抓取或外部调用。
# 未放入管线脚本时，本脚本会明确报错退出，不会静默成功。
#
# 可用环境变量：
#   ALPHAFDE_HOME  仓库根目录（默认取本脚本的上一级目录）
# ==============================================================================

DIR="${ALPHAFDE_HOME:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
LOG="$DIR/pipeline_audit.log"
PIPELINE="$DIR/scripts/pipeline_policy_radar.py"

timestamp() { date -u +"%Y-%m-%dT%H:%M:%SZ"; }

if [ ! -f "$PIPELINE" ]; then
  echo "pipeline_policy_radar.py 未随本仓库提供；请先放入 scripts/ 或设置 ALPHAFDE_HOME。" >&2
  echo "本仓库的运行时数据来自 static_db.json，无需此管线即可正常启动。" >&2
  exit 1
fi

echo "[$(timestamp)] 触发每日服务雷达自动清洗与更新任务..." >> "$LOG"

# 不使用 set -e：无论管线成功或失败，都必须留下审计记录。
/usr/bin/env python3 "$PIPELINE" >> "$LOG" 2>&1
EXIT_CODE=$?

if [ "$EXIT_CODE" -eq 0 ]; then
  echo "[$(timestamp)] 每日服务雷达清洗成功完成 (Exit Code 0)。" >> "$LOG"
  echo "每日政策清洗完成，已记录审计日志: $LOG"
else
  echo "[$(timestamp)] 每日服务雷达清洗异常，退出码: $EXIT_CODE" >> "$LOG"
  echo "任务执行异常，退出码: $EXIT_CODE（详见 $LOG）" >&2
fi

exit "$EXIT_CODE"
