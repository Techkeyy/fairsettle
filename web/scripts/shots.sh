#!/usr/bin/env bash
# Local only: headless Chrome screenshots at 1280 (headless Chrome cannot go below ~500 px wide, so 375 px views must be checked in a real 375 px viewport instead).
CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
shot(){ "$CH" --headless=new --disable-gpu --hide-scrollbars --force-prefers-reduced-motion --virtual-time-budget=9000 --window-size=$2 --screenshot="$(cygpath -w "$PWD/screenshots/$1.png")" "$3" >/dev/null 2>&1; }
shot lease-1280 1280,2600 http://localhost:5173/lease/0
shot landing-1280 1280,5600 http://localhost:5173/
shot app-1280 1280,900 "http://localhost:5173/app?tab=new"
echo done
