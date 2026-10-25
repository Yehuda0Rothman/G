# Exit Fate v1.02 — Combat Fix

This folder contains the **combat patch source and notes**, not the complete game binary.

## What was changed
The patch adjusts the war-battle damage calculation in `Scene_War 3` for Counter, Shield, Berserker, Light Feet, Blockade, Scatter, and Forcefield.

## Important limitation
The patched portable EXE is about 148 MB. It has **not** been uploaded here; the available GitHub connection can create text files but does not provide a direct binary/release-asset upload for this file. Do not treat the Ruby source in this folder as a drop-in replacement for `Game.exe` or `Game.rgssad`.

## Files
- `Scene_War_3_patched.rb`: patched Ruby source for the war-battle scene.
- `Combat-Fix-notes.txt`: summary of changes and checks performed.
