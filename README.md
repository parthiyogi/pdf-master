# PDF MASTER (0.4)
Working: reader, merge, split, size reducer, image to PDF, PDF to images, image compress/resize/convert, editor (add text, highlight, draw/sign, rotate, delete pages), recent files.
Not built yet: Word conversions, OCR, file manager, settings.

## Put it online from an Android phone (Chrome)
1. Unzip pdf-master.zip with the Files app.
2. Sign up at github.com. Create a new **public** repository named pdf-master.
3. In the repository: Add file > Upload files. Select every file in the unzipped folder EXCEPT deploy.yml, then Commit.
4. Settings > Pages > Source: **GitHub Actions**.
5. Add file > Create new file. Name it exactly `.github/workflows/deploy.yml`, paste the contents of deploy.yml, Commit.
6. Open the Actions tab and wait for the green tick.
7. Open https://YOUR-USERNAME.github.io/pdf-master/
If a menu is missing, turn on "Desktop site" in Chrome.

## Install and use offline
Open the site once with internet, then Chrome menu (⋮) > Add to Home screen > Install.

## Update
Upload the changed files again. The app asks you to update next time you open it online.
