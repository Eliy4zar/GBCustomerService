@echo off
setlocal enabledelayedexpansion
cd /d C:\Apps\ChatBot
git pull origin main
if %errorlevel% equ 0 (
    echo Pull successful, checking for changes...
    git status --porcelain | findstr . >nul
    if %errorlevel% equ 0 (
        echo Changes detected, stopping chatbot and rebuilding...
        pm2 stop chatbot
        npm run build
        if %errorlevel% equ 0 (
            REM Check if current time is between 2 AM and 4 AM (low usage window)
            for /f "tokens=1-2 delims=:" %%a in ("%time%") do set hour=%%a
            if !hour! geq 2 if !hour! leq 4 (
                echo Low usage time detected, starting chatbot...
                pm2 start server.js --name "chatbot"
                pm2 save
            ) else (
                echo High usage time, chatbot stopped. Manual start needed.
                echo Manual start required >> pull_log.txt
            )
        ) else (
            echo Build failed, restarting chatbot...
            pm2 start server.js --name "chatbot"
        )
    ) else (
        echo No changes detected.
    )
) else (
    echo Pull failed.
)
echo Completed at %date% %time% >> pull_log.txt