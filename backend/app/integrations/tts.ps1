# Speaks DSA_TTS_TEXT into the MP3 file named by DSA_TTS_OUT, using the offline voice and
# MP3 encoder that ship with Windows. Run with Windows PowerShell 5.1.
$ErrorActionPreference = 'Stop'

$mp3 = $env:DSA_TTS_OUT
$wav = [IO.Path]::ChangeExtension($mp3, '.wav')
$dir = [IO.Path]::GetDirectoryName($mp3)

Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SetOutputToWaveFile($wav)
$voice.Speak($env:DSA_TTS_TEXT)
$voice.Dispose()

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Transcoding.MediaTranscoder, Windows.Media, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaProperties.MediaEncodingProfile, Windows.Media, ContentType = WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$asTaskOperation = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$asTaskProgress = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress`1' } | Select-Object -First 1

function Wait-Operation($operation, [Type]$resultType) {
    $task = $asTaskOperation.MakeGenericMethod($resultType).Invoke($null, @($operation))
    $task.Wait()
    $task.Result
}

$source = Wait-Operation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($wav)) ([Windows.Storage.StorageFile])
$folder = Wait-Operation ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($dir)) ([Windows.Storage.StorageFolder])
$target = Wait-Operation ($folder.CreateFileAsync([IO.Path]::GetFileName($mp3), [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])

$encoding = [Windows.Media.MediaProperties.MediaEncodingProfile]::CreateMp3([Windows.Media.MediaProperties.AudioEncodingQuality]::Medium)
$transcoder = New-Object Windows.Media.Transcoding.MediaTranscoder
$prepared = Wait-Operation ($transcoder.PrepareFileTranscodeAsync($source, $target, $encoding)) ([Windows.Media.Transcoding.PrepareTranscodeResult])
if (-not $prepared.CanTranscode) { throw "Cannot create MP3: $($prepared.FailureReason)" }
$asTaskProgress.MakeGenericMethod([double]).Invoke($null, @($prepared.TranscodeAsync())).Wait()
