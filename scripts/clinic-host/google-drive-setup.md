# Google Drive Headless Service Account Setup Guide

This guide enables the Clinic PC to silently upload raw DICOM studies to your private Google Drive in the background **without installing Google Drive for Desktop**, without creating any `G:\` virtual drive in Windows Explorer, and without logging into any personal Google account on the shared clinic computer.

---

## 1. Create a Free Google Cloud Project & Service Account

1. Go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Click **Select a project** (top bar) $\rightarrow$ **New Project**.
   - Name it `Clinic-PACS-Sync` and click **Create**.
3. Enable the **Google Drive API**:
   - In the search bar at the top, search for `Google Drive API`.
   - Click on it and press the blue **Enable** button.
4. Create the Service Account:
   - Go to **APIs & Services** $\rightarrow$ **Credentials** (left sidebar).
   - Click **+ CREATE CREDENTIALS** $\rightarrow$ **Service account**.
   - Name: `pacs-uploader`.
   - Click **Create and Continue** $\rightarrow$ **Done** (roles are optional here because access is granted directly on the folder).
5. Generate your Service Account JSON Key:
   - In the Credentials list, find your new service account:
     `pacs-uploader@clinic-pacs-sync-xxxx.iam.gserviceaccount.com`.
   - Click on it $\rightarrow$ Click the **Keys** tab at the top.
   - Click **ADD KEY** $\rightarrow$ **Create new key** $\rightarrow$ Choose **JSON** $\rightarrow$ Click **Create**.
   - A `.json` file will download to your computer.

---

## 2. Prepare Your Destination Google Drive Folder

1. Open [Google Drive](https://drive.google.com/) in your browser (logged into your 5 TB Google account).
2. Create a new folder named `Clinic_PACS_Backup`.
3. Right-click the folder $\rightarrow$ **Share** $\rightarrow$ **Share**.
4. In the "Add people or groups" box, paste the service account email:
   `pacs-uploader@clinic-pacs-sync-xxxx.iam.gserviceaccount.com`.
5. Set its permission to **Editor**.
6. Uncheck "Notify people" (service accounts have no inbox) $\rightarrow$ Click **Share** / **Save**.
7. Copy the **Folder ID**:
   - Double-click to open `Clinic_PACS_Backup` in your browser.
   - Look at the address bar URL:
     `https://drive.google.com/drive/folders/1ABCxyz987654321_yourFolderIdHere`
   - The string after `/folders/` is your **Google Drive Folder ID**.

---

## 3. Place Configuration on Clinic PC

Save the downloaded JSON file as:
`C:\MedicalSandbox\config\service-account.json`

In `C:\MedicalSandbox\config\agent-config.json`, set:
```json
{
  "googleDriveFolderId": "PASTE_YOUR_FOLDER_ID_HERE",
  "radSuiteUrl": "https://yourclinic.com",
  "clinicNodeToken": "SECRET_TOKEN_FROM_RADSUITE_ADMIN"
}
```

That's it! The background agent on the Clinic PC will now stream DICOM files directly into your Google Drive folder silently, completely invisible to anyone using the clinic computer.
