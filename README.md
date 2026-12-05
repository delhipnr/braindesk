# BrainDesk

Daily operations desk: sites, inventory, lifecycle, work queue and site diagrams. Next.js + PostgreSQL, runs locally on Windows.

## Dusre computer par setup (Hinglish)

### 1. Ye install karo
- Git: https://git-scm.com/download/win
- Node.js (26 par test hua hai): https://nodejs.org
- PostgreSQL 18: https://www.postgresql.org/download/windows/ (install ke time jo `postgres` password rakho, wo yaad rakho)

### 2. Private repo download karo
```powershell
git clone https://github.com/delhipnr/braindesk.git C:\BrainDesk
```
Repo owner `delhipnr` hai. Pehli baar browser mein GitHub sign-in khulega; usi account se login karo jiska repo hai (ya jise collaborator banaya gaya hai).
Bina Git: GitHub par repo kholo > Code > Download ZIP > `C:\BrainDesk` mein extract karo (is tareeke se `git pull` nahi chalega).

### 3. Database setting file banao
```powershell
Set-Location C:\BrainDesk
```
```powershell
Copy-Item .env.example .env.local
```
```powershell
notepad .env.local
```
`DATABASE_URL` line mein apna user aur password likho: `postgresql://postgres:APNA_PASSWORD@localhost:5432/braindesk`
Password mein `@ : / #` jaise characters hon to unhe URL-encode karo (`@` = `%40`).

### 4. Install, database aur admin user
```powershell
npm ci
```
```powershell
npm run migrate
```
```powershell
npm run create-admin
```

### 5. Chalao
```powershell
powershell -ExecutionPolicy Bypass -File C:\BrainDesk\start.ps1
```
Browser mein http://127.0.0.1:3400 kholo. Band karne ke liye `Ctrl+C`.
App sirf usi computer par khulta hai (127.0.0.1), network par nahi.

## Naya code lena
```powershell
git -C C:\BrainDesk pull
```
```powershell
npm --prefix C:\BrainDesk ci
```
Phir `start.ps1` dobara chalao (migration apne aap lagti hai).

## Apna data bhi le jana (optional)
GitHub par sirf code hai. Sites, users, inventory aur diagrams PostgreSQL mein hain. Steps 4 ki jagah ye karo.

Purane computer par:
```powershell
& 'C:\PostgreSQL\18\bin\pg_dump.exe' -U postgres -h localhost -Fc -f C:\braindesk.dump braindesk
```
File ko pen drive se naye computer par le jao (GitHub par upload mat karo). Naye computer par:
```powershell
& 'C:\Program Files\PostgreSQL\18\bin\createdb.exe' -U postgres -h localhost braindesk
```
```powershell
& 'C:\Program Files\PostgreSQL\18\bin\pg_restore.exe' -U postgres -h localhost -d braindesk C:\braindesk.dump
```
PostgreSQL kahin aur install ho to `bin` ka path badal lo.

## Diagram hover data
Shape chuno > Command chuno > output paste karo > Attach output > Save diagram. Hover par visual dikhta hai. Data live nahi hai; app kisi device se connect nahi karta.
Supported visuals: `show virtual-chassis`, `show virtual-chassis vc-port`, `show switch`, `show interfaces terse`, `show interfaces status`, aur `Name: value` lines.

## Diagram logo (optional)
Apni logo file `assets/logo.png` naam se rakho; diagram ke kone mein chhapegi. Ye folder GitHub par nahi jata.

## Checks
Microsoft Edge chahiye. Build ke baad:
```powershell
npm run verify:all
```
