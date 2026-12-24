import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') {
  console.error('Automatic helper startup is available on Windows. Use npm run chatgpt on this platform.');
  process.exitCode = 1;
} else {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const script = `
$ErrorActionPreference = 'Stop'
$taskName = 'Tab Sorter ChatGPT helper'
if ($env:TAB_SORTER_REMOVE -eq '1') {
  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($task) {
    Stop-ScheduledTask -TaskName $taskName
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  }
  Write-Output 'Automatic ChatGPT startup disabled.'
  exit
}
$folder = Join-Path $env:LOCALAPPDATA '.tab-sorter'
New-Item -ItemType Directory -Path $folder -Force | Out-Null
$launcher = Join-Path $folder 'start-helper.vbs'
$nodePath = $env:TAB_SORTER_NODE.Replace('"', '""')
$rootPath = $env:TAB_SORTER_ROOT.Replace('"', '""')
$helperPath = (Join-Path $env:TAB_SORTER_ROOT 'scripts/chatgpt-helper.mjs').Replace('"', '""')
$vbs = @(
  'Set shell = CreateObject("WScript.Shell")'
  ('shell.CurrentDirectory = "' + $rootPath + '"')
  ('result = shell.Run("""' + $nodePath + '"" ""' + $helperPath + '""", 0, True)')
  'WScript.Quit result'
) -join [Environment]::NewLine
[System.IO.File]::WriteAllText($launcher, $vbs)
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute (Join-Path $env:WINDIR 'System32/wscript.exe') -Argument ('"' + $launcher + '"')
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Keeps the local Tab Sorter ChatGPT connection available.' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Output 'ChatGPT helper enabled. It will start quietly when you sign in to Windows.'
`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, TAB_SORTER_NODE: process.execPath, TAB_SORTER_ROOT: root, TAB_SORTER_REMOVE: process.argv.includes('--remove') ? '1' : '0' },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) console.error('Could not set up automatic startup. Run npm run chatgpt to start the helper manually.');
  process.exitCode = result.status ?? 1;
}
