$ErrorActionPreference="Stop"
$bin='node_modules\@embedded-postgres\windows-x64\native\bin'
function Start-ClipService($exe,$arguments,$log){
  Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList $arguments -RedirectStandardOutput ".local/$log.log" -RedirectStandardError ".local/$log.err" -PassThru | Select-Object Id,ProcessName
}
function Test-ClipPort($port){
 $client=[System.Net.Sockets.TcpClient]::new()
 try{$client.Connect("127.0.0.1",$port);return $true}catch{return $false}finally{$client.Dispose()}
}
if(!(Test-ClipPort 55439)){& "$bin\pg_ctl.exe" -D .local/pg -l .local/pg.log -o "-p 55439 -h 127.0.0.1" start}
if(!(Test-ClipPort 56389)){Start-ClipService (Get-ChildItem .local/redis -Recurse -Filter redis-server.exe).FullName '.local/redis.conf' 'redis'}
$env:MEDIA_SECRET=((Get-Content .env | Select-String '^MEDIA_SECRET=').Line -split '=')[1]
if(!(Test-ClipPort 8791)){Start-ClipService '.venv\Scripts\python.exe' 'media/service.py' 'media'}
if(!(Test-Path .local/worker.pid) -or !(Get-Process -Id (Get-Content .local/worker.pid) -ErrorAction SilentlyContinue)){
 $w=Start-ClipService 'node.exe' '--env-file=.env worker.mjs' 'worker'
 $w.Id | Set-Content .local/worker.pid
}
if(!(Test-ClipPort 8787)){Start-ClipService '.venv\Scripts\python.exe' 'app.py' 'download'}
if(!(Test-ClipPort 3200)){Start-ClipService 'node.exe' 'node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3200' 'web'}
