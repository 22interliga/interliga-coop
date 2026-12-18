param(
  [string]$Sdk = "$env:LOCALAPPDATA/Android/Sdk",
  [Parameter(Mandatory=$true)][string]$Output,
  [Parameter(Mandatory=$true)][string]$BuildDir,
  # CMD005-F: a atualizacao so instala por cima (sem perder dados do app) se
  # for assinada com a MESMA chave das versoes ja instaladas (0.2.x/0.3.1).
  [string]$Keystore = (Join-Path $PSScriptRoot '../build-cmd004e/homologacao.jks'),
  [switch]$NovaChave,
  [double]$MinimoLivreGB = 3
)
$ErrorActionPreference = 'Stop'
# CMD005-F: nao compilar sem espaco em disco suficiente.
$livre = (Get-PSDrive -Name ([IO.Path]::GetPathRoot([IO.Path]::GetFullPath($BuildDir)).Substring(0,1))).Free / 1GB
if($livre -lt $MinimoLivreGB){ throw ("Espaco livre insuficiente: {0:N2} GB (minimo {1} GB). Compilacao nao iniciada." -f $livre,$MinimoLivreGB) }
if(-not (Test-Path -LiteralPath $Keystore) -and -not $NovaChave){ throw "Chave de assinatura nao encontrada em $Keystore. Sem ela a atualizacao nao instala por cima da versao atual. Use -NovaChave so para instalacao nova." }
$PSNativeCommandUseErrorActionPreference = $true
$tools = Join-Path $Sdk 'build-tools/36.0.0'
$jar = Join-Path $Sdk 'platforms/android-36.1/android.jar'
$stage = [IO.Directory]::CreateDirectory($BuildDir).FullName
$classes = [IO.Directory]::CreateDirectory((Join-Path $stage 'classes')).FullName
$dex = [IO.Directory]::CreateDirectory((Join-Path $stage 'dex')).FullName
$res = Join-Path $stage 'res.zip'
$base = Join-Path $stage 'base.apk'
$aligned = Join-Path $stage 'aligned.apk'
$key = if($NovaChave){ Join-Path $stage 'homologacao.jks' } else { (Resolve-Path -LiteralPath $Keystore).Path }
& "$tools/aapt2.exe" compile --dir "$PSScriptRoot/res" -o $res
& "$tools/aapt2.exe" link -I $jar --manifest "$PSScriptRoot/AndroidManifest.xml" --version-code 7 --version-name '0.3.2-homologacao' -o $base $res
$sources = (Get-ChildItem "$PSScriptRoot/src" -Filter '*.java').FullName
& javac -encoding UTF-8 --release 11 -classpath $jar -d $classes @sources
$compiled = (Get-ChildItem $classes -Recurse -Filter '*.class').FullName
& "$tools/d8.bat" --lib $jar --min-api 31 --output $dex @compiled
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::Open($base,[IO.Compression.ZipArchiveMode]::Update)
try{[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $dex 'classes.dex'),'classes.dex')|Out-Null}
finally{$zip.Dispose()}
& "$tools/zipalign.exe" -f 4 $base $aligned
if($NovaChave -and -not (Test-Path -LiteralPath $key)){
  & keytool -genkeypair -keystore $key -storepass android -keypass android -alias coop-teste -keyalg RSA -keysize 2048 -validity 365 -dname 'CN=Interliga Coop Homologacao'
}
& "$tools/apksigner.bat" sign --ks $key --ks-pass pass:android --key-pass pass:android --out $Output $aligned
& "$tools/apksigner.bat" verify --verbose $Output
