Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exe = dir & "\target\release\wavecraft-app.exe"
If Not fso.FileExists(exe) Then
    exe = dir & "\wavecraft-app.exe"
End If
If fso.FileExists(exe) Then
    shell.CurrentDirectory = dir
    shell.Run """" & exe & """", 0, False
Else
    MsgBox "wavecraft-app.exe not found in " & dir, 48, "WaveCraft"
End If
