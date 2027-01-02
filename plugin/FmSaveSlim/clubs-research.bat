@echo off
rem Looks through your newest FM save for where it keeps every club's FM id (for the crests):
rem Maccabi Haifa, PSV, Rennes, Bournemouth, Sparta Praha, SK Rapid, Celtic, Crvena zvezda, CSKA Sofia, Riga, Hapoel Beer Sheva, Bnei Sakhnin.
"%~dp0FmSaveSlim.exe" --name=clubs --people=1093,1028,884,600,476,155,1569,1955,22069955,47053664,1085,7860421 %*
