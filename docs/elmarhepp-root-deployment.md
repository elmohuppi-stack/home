# Deployment: `elmarhepp.de`

> **Sonderfall — kein Docker.** Für eine Handvoll statischer Dateien einen Container zu
> starten wäre Aufwand ohne Gegenwert. Die Seite wird per `rsync` in ein
> Verzeichnis kopiert und vom Host-`nginx` über die `root`-Directive
> ausgeliefert. **Alle anderen Apps** folgen dem Standard im Repo `platform`
> (`NEUE-APP.md`, `ARCHITEKTUR.md`, `DEPLOYMENT.md`) — dieses Dokument
> beschreibt ausdrücklich nur die Ausnahme.
>
> **Für KI-Agenten:** [`AGENTENREGELN.md`](AGENTENREGELN.md) — Zugriff, Bündelung
> von SSH-Aufrufen, Deploy-Pfad und die drei Fallen dieser nginx-Site.

## Server

| | |
|---|---|
| Host | **nuernberg-16gb** bei netcup, SSH-Alias `elmarhepp` |
| Webserver | Host-`nginx` als Router für alle Subdomains |
| TLS | Let's Encrypt / certbot, Erneuerung per `certbot.timer` |
| Deploy-Pfad | `/var/www/elmarhepp-root` |

> **Bis zum 15. August 2026 lief das auf einem Hetzner-Server.** Der Umzug ist in
> `platform/UMZUG-NETCUP.md` protokolliert. Pfade wie `/etc/hetzner/` gibt es
> seitdem nicht mehr; die Betreiberangaben liegen in `/etc/elmarhepp/legal.env`.

## Domains

- `https://elmarhepp.de/` — die Seite
- `https://www.elmarhepp.de/` — 301 auf die Hauptdomain
- `http://…` — 301 auf HTTPS

Zertifikat unter `/etc/letsencrypt/live/elmarhepp.de/`, ausgestellt für beide
Namen.

## Redeploy

```bash
cd /Users/elmarhepp/workspace/home
make deploy
```

`DEPLOY_HOST=elmarhepp` und `DEPLOY_PATH=/var/www/elmarhepp-root` sind im
`Makefile` vorgegeben; beide müssen im Normalfall nicht gesetzt werden. Das Ziel
lädt per `rsync --delete` hoch und ruft danach auf dem Server
`scripts/generate-legal-config.sh` auf.

Ein Neustart ist nicht nötig. `nginx` wird nur neu geladen, wenn sich die
Server-Konfiguration selbst ändert.

## Was der Webroot nicht enthalten darf

`/var/www/elmarhepp-root` **ist** der öffentliche Webroot: jede Datei darin ist
unter `https://elmarhepp.de/<pfad>` abrufbar. Bis zum 16. August 2026 lagen dort
`README.md`, das `Makefile` und `docs/` — inklusive dieser Datei und einer Kopie
der nginx-Site — und waren mit `200` abrufbar. Sie stammten aus einem Upload,
bevor der `rsync` seine `--exclude`-Liste bekam; da `--exclude` eine Datei
zugleich vor `--delete` schützt, wären sie von allein nie verschwunden.

Zwei Maßnahmen, die zusammengehören:

- Der `rsync` in `deploy` schließt `Makefile`, `README.md` und `docs/` aus.
- Die nginx-Site sperrt `/scripts/` und alles, was mit einem Punkt beginnt.
  `scripts/` **muss** hochgeladen werden — der Server erzeugt damit
  `legal-config.js` —, darf aber nicht ausgeliefert werden.

Eine Ausnahme in die andere Richtung: `legal-config.js` wird **nicht**
hochgeladen. Es entsteht auf dem Server aus `/etc/elmarhepp/legal.env`; ein
Upload aus der lokalen `.env` könnte das Impressum stillschweigend auf einen
alten Stand zurücksetzen.

## Zwei Zeilen in der nginx-Site, die man kennen muss

```nginx
try_files $uri $uri.html $uri/ /index.html;
```

Das `$uri.html` ist seit dem 9. August 2026 nötig. Ohne es liefert `/impressum`
die Startseite aus, weil der SPA-Fallback greift — und genau auf diese beiden
Pfade zeigen die Fußzeilen **aller** Apps unter `elmarhepp.de`
(`platform/DEPLOYMENT.md`, Abschnitt 9).

```nginx
location ~ ^/(scripts|\.) { return 404; }
```

Die Sperre aus dem Abschnitt oben.

### Die ACME-Ausnahme — sonst läuft das Zertifikat ab

```nginx
location ^~ /.well-known/acme-challenge/ {
    root /var/www/elmarhepp-root;
    default_type text/plain;
}
```

Diese Site ist die **einzige** mit `authenticator = webroot`; alle Subdomains
nutzen das nginx-Plugin, das seine Regeln selbst setzt. `webroot` bedeutet:
certbot legt die Token-Datei unter
`/var/www/elmarhepp-root/.well-known/acme-challenge/` ab und erwartet, dass
nginx sie ausliefert.

Die Sperre darüber (`^/(scripts|[.])`) fängt aber **jeden** Pfad ab, der nach
dem Schrägstrich mit einem Punkt beginnt — also auch `/.well-known/…`. Da
Regex-Locations Vorrang vor `location /` haben, antwortete nginx auf die
Challenge mit `404`, und die Erneuerung scheiterte mit
`urn:ietf:params:acme:error:unauthorized`.

Genau das passierte im Herbst 2026: das Zertifikat lief am **4. November 2026**
ab und die Seite zeigte bis zur Reparatur am **15. November 2026** eine
Zertifikatswarnung. Vom 6. August bis zum 4. November gab es keinen
Erneuerungslauf, der die Sperre hätte auffallen lassen — der erste fällige Lauf
scheiterte, und danach jeder weitere.

`^~` ist zwingend: es hält die Regex-Locations fern, die sonst wieder gewinnen
würden. Der Block steht bewusst **vor** der Sperre. `$uri.html`-Fallback und
`/scripts/`-Sperre bleiben davon unberührt.

Prüfen, ob der Pfad erreichbar ist (erwartet `200`, nicht `404`):

```bash
sudo mkdir -p /var/www/elmarhepp-root/.well-known/acme-challenge
echo probe | sudo tee /var/www/elmarhepp-root/.well-known/acme-challenge/probe
curl -s -o /dev/null -w '%{http_code}\n' \
  https://elmarhepp.de/.well-known/acme-challenge/probe   # 200
sudo rm -rf /var/www/elmarhepp-root/.well-known
```

Erneuern — `--force-renewal` ist nur bei einer bereits abgelaufenen Karte
nötig, sonst genügt `renew`:

```bash
sudo certbot renew --cert-name elmarhepp.de --force-renewal
sudo systemctl reload nginx
```

Bei `--non-interactive` wartet certbot vorab eine zufällige Spanne von bis zu
fünf Minuten („random delay"). Das ist kein Hänger.

Erklärung der Ursache im Log nachlesen:

```bash
sudo grep -A3 'Could not renew' /var/log/letsencrypt/letsencrypt.log | tail -20
```

Sicherung der Konfiguration vor der Impressum-Änderung:
`/etc/nginx/sites-available/elmarhepp-root.conf.bak-2026-08-09`,
vor der ACME-Ausnahme:
`/etc/nginx/sites-available/elmarhepp-root.conf.bak-2026-11-15`.

## Prüfung nach einem Deploy

```bash
curl -I https://elmarhepp.de/                     # 200
curl -I http://www.elmarhepp.de/                  # 301
curl -sI https://elmarhepp.de/impressum | head -1 # 200, nicht die Startseite
curl -sI https://elmarhepp.de/scripts/generate-legal-config.sh | head -1  # 404
curl -s  https://elmarhepp.de/legal-config.js | head -3                   # echte Werte
sudo certbot certificates --cert-name elmarhepp.de | grep Expiry         # VALID, > 20 Tage
```

Nach jeder Änderung an der Server-Block-Konfiguration zusätzlich prüfen, dass die
ACME-Ausnahme nicht verlorengegangen ist (erwartet `200`, nicht `404` — sonst
läuft das Zertifikat beim nächsten Lauf ab):

```bash
grep -q '^    location ^~ /.well-known/acme-challenge/' \
  /etc/nginx/sites-available/elmarhepp-root.conf && echo 'ACME ok'
```
