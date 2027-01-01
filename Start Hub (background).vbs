' Starts Hub quietly in the background without opening the browser.
' The "Hub" sign-in task runs this, so http://localhost:4747 is always ready.
' If Hub is already running, the second copy simply exits.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)
sh.Run "node server.js", 0, False
