# BrainDesk

Daily operations desk: sites, inventory, lifecycle, work queue, site diagrams and VeloCloud discovered edges. Next.js + PostgreSQL + Python, runs locally on Windows.

## Ek command se install / update / start (Hinglish)

PowerShell kholo aur ye chalao. Git, Node.js, Python aur PostgreSQL na hon to `winget` se install ho jate hain.

```powershell
irm https://raw.githubusercontent.com/delhipnr/braindesk/main/install.ps1 | iex
```

Ye script: code `C:\BrainDesk` mein laata hai (ya `git pull` se update karta hai), database `braindesk` banata hai, `.env.local` likhta hai, packages install karta hai, database update karta hai, pehli baar Administrator aur Root user puchta hai, aur app start kar deta hai. Address screen par chhapta hai (pehla khaali port, 3400 se shuru, sirf `127.0.0.1`). Dobara chalane se update + start hota hai; aapka data nahi chhua jata.

Options (command se pehle set karo): `$env:BRAINDESK_DIR='D:\BrainDesk'` (folder), `$env:BRAINDESK_PGPASSWORD='...'` (password na puche), `$env:BRAINDESK_NOSTART='1'` (sirf setup).

Sirf start karna ho:
```powershell
powershell -ExecutionPolicy Bypass -File C:\BrainDesk\start.ps1
```

## Users
- **Root**: sab kuch kar sakta hai aur **sirf Root hi Administrator add / role change / password reset** kar sakta hai. Banane ke liye: `npm run create-root`.
- **Administrator**: users (Administrator ke alawa), sites, settings, orchestrators.
- Standard User, Auditor, Read Only: pehle jaisa.

## Orchestrator se discovered edges (VeloCloud)
1. Admin ya Root: menu **Orchestrators** > Add profile (naam, `https://...` address, read-only username, password, kitne minute baad dobara fetch).
2. Worker `scripts/velocloud_fetch.py` (sirf Python standard library) chalata hai: login > edges ki list > har edge ka configuration stack (WAN, routed aur management IPs). Phir schedule par lagatar dobara fetch karta hai. **Fetch now** se turant.
3. Edges **Inventory > Discovered profile (no site)** mein "Discovered edge" tag ke saath dikhte hain; "addresses" par click karke IPs dekho. Edge ko site mein "Move" kar sakte ho; agle fetch usi record ko update karte hain.
4. Password database mein encrypted hai (key `BETTER_AUTH_SECRET` se), screen, logs ya export mein kabhi nahi aata. Naye computer par password dobara daalna padega.
5. Kuch delete nahi hota: edge orchestrator se hat jaye to bhi record rehta hai (Seen time rukh jata hai). Account ko READ:ENTERPRISE_PROFILE ka haq na ho to addresses nahi aate; status mein likha aata hai.

## Logo aur export
**Settings & export** page: koi bhi logo (PNG/JPG/WebP, 600 KB tak) upload karo; har site diagram ke kone mein chhapta hai. Wahin ek click mein poora data JSON (passwords ke bina) aur inventory CSV download hota hai.

## Doosre computer par data le jana (optional)
GitHub par sirf code hai. Poora data chahiye to purane computer par:
```powershell
& 'C:\PostgreSQL\18\bin\pg_dump.exe' -U postgres -h localhost -Fc -f C:\braindesk.dump braindesk
```
File pen drive se le jao (GitHub par upload mat karo). Naye computer par install command ke baad:
```powershell
& 'C:\PostgreSQL\18\bin\pg_restore.exe' -U postgres -h localhost -d braindesk --clean --if-exists C:\braindesk.dump
```
PostgreSQL ka `bin` path alag ho to badal lo. Restore ke baad orchestrator passwords dobara daalo.

## Diagram hover data
Shape chuno > Command chuno > output paste karo > Attach output > Save diagram. Hover par visual dikhta hai. Data live nahi hai; app kisi device se connect nahi karta. Supported: `show virtual-chassis`, `show virtual-chassis vc-port`, `show switch`, `show interfaces terse`, `show interfaces status`, aur `Name: value` lines.

## Checks
Microsoft Edge chahiye. Build ke baad:
```powershell
npm run verify:all
```
Isme ek nakli (SAMPLE) orchestrator `scripts/mock-orchestrator.mjs` bhi chalta hai; asli orchestrator se kuch nahi judta.


## Live telemetry, Mist and virtual chassis

- **Profiles** (menu *Orchestrators*) can be **VeloCloud** or **Juniper Mist**. For Mist enter the organization id as username and the API token as password
  (stored encrypted, never shown). Behind a corporate proxy untick "Check TLS certificate" or give a CA bundle path.
- **Live telemetry every N seconds** (minimum 5, 0 = off) keeps one collector running per profile. VeloCloud: CPU/memory/flows/tunnels, link metrics
  (bytes, errors, speed, duplex when the API returns them), top talkers, top apps, flows and the raw edge record for up to "Max edges polled" edges
  (the *Watch* list, or the first connected ones). Mist: health of every device and every port (up, speed, duplex, errors, bps) in one call per cycle.
  Everything lands in the `telemetry` table; the latest raw answer of every API call in `api_snapshot`. View it under *Telemetry*; CSV: `/api/export?what=telemetry&hours=24`.
- Data older than `telemetry_days` (table `app_setting`, default 30) is removed hourly. Debug lines of every call are printed in the window running `start.ps1`.
- A Mist **virtual chassis** is one device with several physical members (table `device_member`, shown under Inventory > Discovered data).
- Check: `npm run test:collectors` (uses SAMPLE mock servers, removes its own test rows).
