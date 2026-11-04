================================================================================
           RAD SUITE - CLINIC PC EDGE NODE SETUP & QUICK START
================================================================================

This package turns this computer into an automated, silent DICOM edge gateway 
that actively retrieves MRI/CT studies from your central Hospital PACS, 
losslessly compresses them, and securely uploads them to S3 for remote reading.

ZERO CONSOLE RECONFIGURATION:
You do NOT need to touch or modify any of the 30-40 imaging consoles or review 
PCs in the hospital. The edge node actively queries and pulls cases from the 
central Hospital PACS (172.29.43.250:8040) using whitelisted Calling AET RADIANT.

--------------------------------------------------------------------------------
1. FAST INSTALLATION & CUSTOM DIRECTORIES
--------------------------------------------------------------------------------
- Default Location: C:\MedicalSandbox
  * Right-click "install.bat" and select "Run as Administrator".
- Custom Drive / Directory (e.g. D:\ClinicNode or E:\MedicalSandbox):
  * Open Command Prompt as Administrator and run:
      install.bat D:\MedicalSandbox
    (Or edit install-sandbox.ps1 default param if preferred).
- What install.bat does automatically in ~30-60 seconds:
    * Bootstraps portable Node.js runtime (no installer or dev tools needed).
    * Configures Orthanc DICOM server with Lossless C-GET DIMSE protocol.
    * Registers "Orthanc" and "RadSuiteEdgeAgent" as Native Windows Services.
    * Configures Automatic Failure Recovery (auto-restart if crashed or rebooted).
    * Connects to Hospital PACS (172.29.43.250:8040, AE: HMIS_PACS).
    * Starts automated periodic harvester (every 15 min for today's MRIs).

--------------------------------------------------------------------------------
2. HOW TO MOVE THE FOLDER TO ANOTHER DRIVE / DIRECTORY
--------------------------------------------------------------------------------
Because Windows Services register exact file paths in the Windows Registry, 
do NOT simply cut & paste the folder while services are running.
Instead, use the 30-second safe move procedure:
  1. In the current folder, right-click "uninstall.bat" -> Run as Administrator.
     (This cleanly unregisters the Windows Services; your DICOM files remain safe).
  2. Move the folder to the new location (e.g., D:\MedicalSandbox).
  3. In the new location, right-click "install.bat" -> Run as Administrator.
     Done! The services are re-registered with the new paths in 5 seconds.

--------------------------------------------------------------------------------
3. CONNECTING MULTIPLE CLINIC PC NODES
--------------------------------------------------------------------------------
Rad Suite natively supports multiple edge nodes connecting simultaneously.
To set up multiple clinic PCs:
  1. On each machine, open "agent-config.json" before or after installing.
  2. Set a unique "nodeId" for that machine, for example:
     - PC 1 (Hospital A MRI):    "nodeId": "clinic-mri-hospital-a"
     - PC 2 (Hospital A CT):     "nodeId": "clinic-ct-hospital-a"
     - PC 3 (Satellite Center):  "nodeId": "clinic-satellite-center"
  3. Both connect to "radSuiteUrl": "https://radiology.sehatai.org" with 
     the clinic node token.
  4. In the Rad Suite Web Workstation (/settings > Clinic PC Node), 
     a Node Selector will appear allowing you to monitor telemetry, queue 
     harvests, run diagnostics, and send commands to each node independently!

--------------------------------------------------------------------------------
4. HOW STUDIES ARE HARVESTED FROM HOSPITAL PACS TO S3
--------------------------------------------------------------------------------
1. Central PACS Intake:
   All MRI/CT consoles already push scans to the central PACS (172.29.43.250:8040).
   The Edge Agent communicates with this PACS using Calling AET RADIANT.

2. Automatic Scheduled Ingestion:
   Every 15 minutes, the agent runs a background C-FIND query for today's MRIs.
   Studies matching your filters (e.g. Brain, Spine, LS Spine) are retrieved 
   via C-GET into Orthanc and immediately uploaded to https://s3.sehatai.org/radiology.

3. On-Demand Remote Fetch:
   From home or remote, open Rad Suite Web Workstation -> Settings -> Clinic PC Node:
   - Click "Harvest Today's MRIs" to pull all new MRIs immediately.
   - Or enter an Accession Number (e.g. 2609012345) to fetch that specific study!

--------------------------------------------------------------------------------
5. WHAT HAPPENS ON REBOOT OR SHUTDOWN?
--------------------------------------------------------------------------------
- REBOOT: Both services are registered with "SERVICE_AUTO_START". They launch 
  automatically before any user logs in at the Windows lock screen.
- CRASH RECOVERY: If someone terminates the process, Windows Service Controller 
  automatically re-launches it within 5-10 seconds.
- REDUNDANCY: You can install this exact same folder on another PC connected to 
  the hospital ethernet! Both will pull independently without conflicts.
- ONCE UPLOADED TO S3: Even if the clinic PC is shut down, you can still read 
  all cases from home/remote because the files are safely preserved in S3!

--------------------------------------------------------------------------------
6. ZERO POPUPS GUARANTEE FOR OTHER DOCTORS
--------------------------------------------------------------------------------
- All services run in Windows Session 0 (Isolated LocalSystem Service Mode).
- Other radiologists using this computer will NEVER see popups, CMD windows, 
  or system tray alerts. The desktop remains 100% clean and quiet.
- Logs are silently written to the \Logs subfolder (e.g. C:\MedicalSandbox\Logs\agent.log).

--------------------------------------------------------------------------------
7. UNINSTALLATION
--------------------------------------------------------------------------------
To completely remove the background services, right-click "uninstall.bat" 
and select "Run as Administrator".
================================================================================
