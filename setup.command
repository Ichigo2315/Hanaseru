#!/bin/sh
# Hanaseru setup for macOS: double-click in Finder (opens Terminal). Same as ./setup.sh.
# If macOS says it cannot verify the developer: System Settings → Privacy & Security → Open Anyway, or run `sh setup.sh` in Terminal.
cd "$(dirname "$0")" && sh ./setup.sh
printf '\n按回车关闭这个窗口…'
read -r _
