# Installing Job Hunt

Job Hunt runs on Windows 10 and 11 (64-bit). It uses your own Claude subscription through your own Claude Code, so you need a Claude plan that includes Claude Code.

## 1. Download the installer

Open the [latest release](https://github.com/GamesProSeif/job-hunt/releases/latest) and download `Job-Hunt-Setup-<version>.exe` from its **Assets**.

## 2. Run the installer

The installer isn't code-signed, so Windows may show **Windows protected your PC** the first time you run it. If it does:

1. Click **More info**.
2. Check that the app is `Job-Hunt-Setup-<version>.exe` and the publisher reads **Unknown publisher**, then click **Run anyway**.

Then follow the installer:

1. Choose **Only for me**. It installs for your Windows user and needs no administrator rights.

   ![The installer's "Choose Installation Options" page with "Only for me" selected](images/install/installer-who.png)

2. Keep the suggested folder, or pick another one with **Browse**, then click **Install**.

   ![The installer's "Choose Install Location" page with the destination folder](images/install/installer-location.png)

## 3. Install Claude Code

Job Hunt runs its agents with your Claude Code. Open **PowerShell** (Start → type `PowerShell`) and run:

```powershell
irm https://claude.ai/install.ps1 | iex
```

When it finishes, close PowerShell and open a new one, so it finds the `claude` command.

The app checks your Claude Code on its first screen and before every agent run. If it is missing or too old, the app says so and shows the command to run.

## 4. Create your Claude token

In the new PowerShell, run:

```powershell
claude setup-token
```

Sign in to your Claude account in the browser window it opens. When you're back in PowerShell, it prints a long-lived token for your Claude subscription. This isn't an API key, and it doesn't use API credits. Copy it and paste it into the **Claude** step of the app's setup, then press **Test**.

The app keeps the token on this computer, encrypted for your Windows user, and only sends it to Claude. Treat it like a password: anyone who has it can use your subscription.

### Revoking the token

**Remove** on the Claude step (or in Settings → Setup → Claude) only makes this computer forget the token. To stop the token working everywhere:

1. Go to [claude.ai](https://claude.ai) and open **Settings**.
2. Under **Account**, choose **Log out of all sessions**.

This signs you out on every device, not only this app. To use the app again, create a new token with `claude setup-token`.

## Updates

The app checks for a new version each time it starts and downloads it in the background. When the download finishes, it asks whether to restart now. If you choose **Later**, the update installs the next time you quit. Your data stays where it is, in `%APPDATA%\Job Hunt\data`.
