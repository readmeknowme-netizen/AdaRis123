$ErrorActionPreference = "Stop"

$ProjectRoot = $PSScriptRoot
$DatabasePath = Join-Path $ProjectRoot "db.sqlite3"
$BackupDirectory = Join-Path $ProjectRoot "backups"

New-Item -ItemType Directory -Path $BackupDirectory -Force | Out-Null

Write-Host ""
Write-Host "1 - Create database backup"
Write-Host "2 - Restore database from backup"
$Choice = Read-Host "Enter 1 or 2"

if ($Choice -eq "1") {
    if (-not (Test-Path -LiteralPath $DatabasePath)) {
        throw "Database file was not found."
    }

    $Timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
    $ArchivePath = Join-Path $BackupDirectory "backup_$Timestamp.zip"
    $TempDirectory = Join-Path $BackupDirectory ("temp_" + [guid]::NewGuid())

    try {
        New-Item -ItemType Directory -Path $TempDirectory -Force | Out-Null

        Copy-Item -LiteralPath $DatabasePath `
            -Destination (Join-Path $TempDirectory "db.sqlite3")

        Compress-Archive `
            -Path (Join-Path $TempDirectory "*") `
            -DestinationPath $ArchivePath `
            -Force

        Write-Host ""
        Write-Host "Backup created:"
        Write-Host $ArchivePath
    }
    finally {
        Remove-Item -LiteralPath $TempDirectory `
            -Recurse -Force -ErrorAction SilentlyContinue
    }
}
elseif ($Choice -eq "2") {
    $Archives = @(
        Get-ChildItem -LiteralPath $BackupDirectory `
            -Filter "backup_*.zip" -File |
        Sort-Object LastWriteTime -Descending
    )

    if ($Archives.Count -eq 0) {
        throw "No backup archives were found in the backups folder."
    }

    Write-Host ""
    for ($Index = 0; $Index -lt $Archives.Count; $Index++) {
        Write-Host "$($Index + 1) - $($Archives[$Index].Name)"
    }

    $SelectedNumber = Read-Host "Enter the backup number to restore"

    if ($SelectedNumber -notmatch '^\d+$') {
        throw "Enter a number from the list."
    }

    $SelectedIndex = [int]$SelectedNumber - 1

    if ($SelectedIndex -lt 0 -or $SelectedIndex -ge $Archives.Count) {
        throw "That number is not in the list."
    }

    $SelectedArchive = $Archives[$SelectedIndex].FullName
    $TempDirectory = Join-Path $BackupDirectory ("restore_" + [guid]::NewGuid())
    $RestoredDatabase = Join-Path $TempDirectory "db.sqlite3"

    try {
        New-Item -ItemType Directory -Path $TempDirectory -Force | Out-Null

        Expand-Archive -LiteralPath $SelectedArchive `
            -DestinationPath $TempDirectory -Force

        if (-not (Test-Path -LiteralPath $RestoredDatabase)) {
            throw "The selected archive has no db.sqlite3. The current database was not changed."
        }

        if (Test-Path -LiteralPath $DatabasePath) {
            $Timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
            $SafetyCopy = Join-Path $BackupDirectory `
                "before_restore_$Timestamp.sqlite3"

            Copy-Item -LiteralPath $DatabasePath -Destination $SafetyCopy

            Write-Host "Current database saved as:"
            Write-Host $SafetyCopy
        }

        Copy-Item -LiteralPath $RestoredDatabase `
            -Destination $DatabasePath -Force

        Write-Host ""
        Write-Host "Database restored from:"
        Write-Host $SelectedArchive
    }
    finally {
        Remove-Item -LiteralPath $TempDirectory `
            -Recurse -Force -ErrorAction SilentlyContinue
    }
}
else {
    Write-Host "Cancelled. Enter 1 or 2 next time."
}
