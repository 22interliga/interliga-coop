param(
  [string]$Sdk = "$env:LOCALAPPDATA/Android/Sdk",
  [Parameter(Mandatory=$true)][string]$Output,
  [Parameter(Mandatory=$true)][string]$BuildDir
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$tools = Join-Path $Sdk 'build-tools/36.0.0'
$jar = Join-Path $Sdk 'platforms/android-36.1/android.jar'
$stage = [IO.Directory]::CreateDirectory($BuildDir).FullName
$classes = [IO.Directory]::CreateDirectory((Join-Path $stage 'classes')).FullName
$dex = [IO.Directory]::CreateDirectory((Join-Path $stage 'dex')).FullName
$res = Join-Path $stage 'res.zip'
$base = Join-Path $stage 'base.apk'
$aligned = Join-Path $stage 'aligned.apk'
$key = Join-Path $stage 'homologacao.jks'
& "$tools/aapt2.exe" compile --dir "$PSScriptRoot/res" -o $res
& "$tools/aapt2.exe" link -I $jar --manifest "$PSScriptRoot/AndroidManifest.xml" --version-code 3 --version-name '0.2.1-homologacao' -o $base $res
$sources = (Get-ChildItem "$PSScriptRoot/src" -Filter '*.java').FullName
& javac -encoding UTF-8 --release 11 -classpath $jar -d $classes @sources
$compiled = (Get-ChildItem $classes -Recurse -Filter '*.class').FullName
& "$tools/d8.bat" --lib $jar --min-api 31 --output $dex @compiled
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::Open($base,[IO.Compression.ZipArchiveMode]::Update)
try{[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $dex 'classes.dex'),'classes.dex')|Out-Null}
finally{$zip.Dispose()}
& "$tools/zipalign.exe" -f 4 $base $aligned
if(-not (Test-Path -LiteralPath $key)){
  & keytool -genkeypair -keystore $key -storepass android -keypass android -alias coop-teste -keyalg RSA -keysize 2048 -validity 365 -dname 'CN=Interliga Coop Homologacao'
}
& "$tools/apksigner.bat" sign --ks $key --ks-pass pass:android --key-pass pass:android --out $Output $aligned
& "$tools/apksigner.bat" verify --verbose $Output
