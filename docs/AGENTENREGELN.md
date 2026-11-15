# Arbeitsregeln für Agenten auf `nuernberg-16gb`

> **Für wen:** KI-Agenten (Cline o. ä.), die in diesem Repo oder direkt auf dem
> Server arbeiten. **Warum:** Am 15. November 2026 hat ein Agent hier ein
> korrektes Ergebnis geliefert — und dabei fast den Server verloren, weil er die
> geteilte Infrastruktur nicht als solche behandelt hat. Dieses Dokument ist die
> Konsequenz daraus.
>
> Menschen lesen stattdessen [`elmarhepp-root-deployment.md`](elmarhepp-root-deployment.md).

## Die eine Regel, aus der alles folgt

**`elmarhepp.de` ist keine eigene Maschine. Es ist ein `server`-Block unter 14.**

```bash
$ sudo ls /etc/nginx/sites-enabled/
benzin-preise.conf  default  elmarhepp-root.conf  elmo-scanner.conf
finanzen.conf  knora.conf  mathe-quiz.conf  mediathek.conf
pick-the-place.conf  prowiki.conf  root-placeholder.conf  sari.conf
umami.conf  wandervogel.conf  wetter.conf
```

Ein `nginx -s reload` betrifft alle. Ein Ausfall trifft alle. Eine
Firewall-Regel, die dich aussperrt, sperrt dich für *alles* aus. Deshalb gilt:
**jede Aktion auf dem Host wird als Änderung an einer geteilten Maschine
behandelt, nicht als Änderung an einer Website.**

Der Fehler im November entstand genau hier: Das Problem lag *innerhalb* eines
`server`-Blocks, gelöst wurde es (richtig), aber die Diagnose danach — „Server
ist tot, alle Ports dicht" — hätte ohne die externe Gegenprobe zum Herunterfahren
einer gesunden Maschine geführt.

## 1. Zugriff

| | |
|---|---|
| SSH-Alias | `elmarhepp` (aus `~/.ssh/config`) |
| Host | `159.195.214.166`, User `root` |
| Auth | SSH-Key, kein Passwort-Login |
| Rettung | netcup SCP → Server `nuernberg-16gb` → **Konsole** (VNC) |

```bash
ssh elmarhepp 'hostname'     # muss ohne Rückfrage durchlaufen
```

**Immer `-o BatchMode=yes -o ConnectTimeout=10` verwenden.** Ohne `BatchMode`
bleibt ein Aufruf an einer Passwortabfrage hängen, ohne `ConnectTimeout` an einem
stillen Paketfilter — beides sieht wie ein Hänger aus und kostet Minuten.

`ssh` gibt hier verdächtig oft „Connection refused": **das ist kein Beweis für
einen toten Server**, siehe §5.


## 2. Verbindungen bündeln — die teuerste Lehre

Der Agent hat im November dutzende Einzelverbindungen in Folge aufgebaut, um
Logs, Status und Diffs zu prüfen. Das ist langsam, erzeugt Last und — falls
`fail2ban` oder `sshd`-Rate-Limits aktiv wären — eine Sperre, die dich komplett
ausschließt.

**Schlecht** (drei Verbindungen, drei Handshakes, drei Chancen auf Timeout):

```bash
ssh elmarhepp 'systemctl is-active nginx'
ssh elmarhepp 'sudo ls /etc/nginx/sites-enabled/'
ssh elmarhepp 'sudo tail -3 /var/log/letsencrypt/letsencrypt.log'
```

**Gut** (eine Verbindung, alles drin):

```bash
ssh -o BatchMode=yes -o ConnectTimeout=10 elmarhepp '
  systemctl is-active nginx
  echo ===
  sudo ls /etc/nginx/sites-enabled/
  echo ===
  sudo tail -3 /var/log/letsencrypt/letsencrypt.log
'
```

**Regel:** ein `ssh`-Aufruf pro Prüfschritt, nicht pro Frage. Wenn dir eine
zweite Frage einfällt: nimm sie beim nächsten Aufruf mit.

Kein `ssh -t`, kein Pager (`journalctl` immer mit `--no-pager`), keine
interaktiven Kommandos. Für lange Läufe: im Hintergrund starten, in eine Datei
schreiben, später abholen — nicht am SSH-Kanal auf das Ergebnis warten.

```bash
ssh elmarhepp 'sudo certbot renew --cert-name elmarhepp.de > /tmp/renew.log 2>&1; echo "exit:$?" >> /tmp/renew.log'
# ... später:
ssh elmarhepp 'tail -20 /tmp/renew.log'
```

## 3. Deployen

```bash
cd /Users/elmarhepp/workspace/home
make deploy
```

Das ist der **einzige** Weg für Inhalte. Was dabei passiert:

1. `rsync -av --delete` nach `elmarhepp:/var/www/elmarhepp-root/`
2. auf dem Server: `bash scripts/generate-legal-config.sh`

**Nicht** per `scp` einzelne Dateien hochladen. `rsync --delete` würde sie beim
nächsten Deploy ohnehin entfernen — aber bis dahin liegen sie im öffentlichen
Webroot, und das war am 16. August 2026 schon einmal der Fehler.

Was **nicht** hochgeladen wird und warum:

| Ausgeschlossen | Grund |
|---|---|
| `Makefile`, `README.md`, `docs/` | Webroot ist öffentlich — wären mit `200` abrufbar |
| `.env`, `legal-config.js` | enthalten die ladungsfähige Anschrift; maßgeblich ist `/etc/elmarhepp/legal.env` auf dem Server |
| `.git/`, `.vscode/` | gehört nicht auf den Webserver |

`scripts/` **wird** hochgeladen (der Server braucht den Generator), ist aber in
der nginx-Site gesperrt. Wer die Sperre anfasst, prüft danach, dass
`/scripts/generate-legal-config.sh` weiter `404` liefert.

Kein nginx-Reload nach einem normalen Deploy — die `root`-Directive liest vom
Dateisystem. Reload nur, wenn sich die Site-Config ändert.

## 4. Die nginx-Site

| | |
|---|---|
| Server | `/etc/nginx/sites-available/elmarhepp-root.conf` |
| Repo-Kopie | `docs/elmarhepp-root.nginx.conf` |

**Beide sind zu pflegen.** Die Repo-Kopie ist die versionierte Zweitschrift; nach
jeder Änderung auf dem Server wird sie nachgezogen. Weicht sie ab, ist das ein
Fehler, kein Schönheitsproblem — beim nächsten Vorfall glaubt sonst jemand der
falschen Datei.

Ablauf für Änderungen:

```bash
ssh elmarhepp 'sudo cp /etc/nginx/sites-available/elmarhepp-root.conf \
  /etc/nginx/sites-available/elmarhepp-root.conf.bak-$(date +%F)'
# ... ändern, dann:
ssh elmarhepp 'sudo nginx -t && sudo systemctl reload nginx'
```

`nginx -t` **vor** dem Reload, immer. Ein syntaktisch kaputter Reload lässt den
alten Master weiterlaufen (`nginx` testet vor dem Übernehmen), aber ein
inhaltlich kaputter Reload nimmt alle 20 Domains mit.

### Die drei Fallen dieser Site

**Falle 1 — Punktdateien-Sperre frisst ACME.**

```nginx
location ~ ^/(scripts|[.]) { return 404; }   # fängt /.well-known/acme-challenge/
```

Die Sperre ist nötig (Webroot ist öffentlich), aber Regex-Locations haben Vorrang
vor `location /`. Diese Site ist die **einzige** mit `authenticator = webroot`;
alle Subdomains nutzen das nginx-Plugin, das temporäre Regeln setzt und die Sperre
nie berührt. Deshalb fiel der Fehler nur hier auf — und niemandem, weil vom
6. August bis 4. November 2026 kein Erneuerungslauf fällig war. Am 4. November
lief das Zertifikat ab, repariert erst am 15. November.

Erlaubt ist die `^~`-Prefix-Location **vor** der Sperre — `^~` ist Pflicht, sonst
gewinnt die Regex wieder:

```nginx
location ^~ /.well-known/acme-challenge/ {
    root /var/www/elmarhepp-root;
    default_type text/plain;
}
```

**Falle 2 — der SPA-Fallback verschluckt `/impressum`.**

```nginx
try_files $uri $uri.html $uri/ /index.html;
```

Ohne `$uri.html` liefert `/impressum` die Startseite. Auf genau diese beiden Pfade
zeigen die Fußzeilen **aller** Apps. Das ist kein Schönheitsfehler, sondern eine
Rechtsseite, die nicht erreichbar ist.

**Falle 3 — `^~` und Reihenfolge.** Prefix-Locations werden gegen Regex-Locations
geprüft; ein Treffer mit `^~` beendet die Suche sofort, ohne die Regexe zu
konsultieren. Wer den ACME-Block *hinter* die Sperre verschiebt, baut den Fehler
wieder ein — Syntax bleibt gültig, `nginx -t` bleibt grün, das Zertifikat stirbt
90 Tage später.

## 5. Wenn „alles tot" aussieht — die Gegenprobe

Der November-Vorfall: Nach mehreren schnellen SSH-Verbindungen antwortete der Host
auf **keinen** TCP-Port mehr. Naheliegend war „Fail2ban hat mich gesperrt". Das
war falsch — und der Unterschied ist wichtig, denn die eine Ursache löst sich von
selbst, die andere erforderte einen Reboot.

**Vorgehen, bevor irgendjemand einen Reboot auslöst:**

```bash
# 1. Lebt der Host? (ICMP aus der Ferne — ttl verrät, wer antwortet)
ping -c 3 -W 2000 159.195.214.166

# 2. Ist es MEINE IP? Gegenprobe von externen Standorten:
curl -s --max-time 15 'https://check-host.net/check-http?host=https%3A%2F%2Felmarhepp.de%2F' \
  -H 'Accept: application/json'
# request_id nehmen, 12 s warten, dann:
curl -s --max-time 15 'https://check-host.net/check-result/<request_id>' \
  -H 'Accept: application/json'
```

Die Deutung:

| Befund | Bedeutung | richtige Reaktion |
|---|---|---|
| ICMP antwortet, TCP dicht, **externe Knoten kommen durch** | Sperre gegen *meine* IP (`fail2ban`, `nftables`) | von außen entsperren oder warten, **nicht** rebooten |
| ICMP antwortet, TCP dicht, **externe Knoten auch abgewiesen** | Netzwerk-Firewall/Dienst weg | Konsole, `nft list ruleset`, `ip -br a` |
| Kein ICMP, kein TCP | Host aus | netcup SCP → Reboot |

Im November: `ttl=57` (Host selbst), aber Polen und Iran meldeten
`Connection refused`, Bulgarien Timeout. Also **keine** IP-Sperre — der Dienst war
weg, und der Reboot war die richtige Entscheidung. Ohne die externe Gegenprobe
hätte man endlos an einer „Sperre" herumgedoktert, die es nicht gab.

Nebenbei: Ein `curl` auf eine gerade gelöschte Datei kann `200` aus dem Cache
liefern. Bei Löschprüfungen `-H 'Cache-Control: no-cache'` mitgeben.

## 6. Zertifikate

| | |
|---|---|
| Zertifikat | `/etc/letsencrypt/live/elmarhepp.de/fullchain.pem` |
| Renewal-Config | `/etc/letsencrypt/renewal/elmarhepp.de.conf` |
| Authenticator | `webroot` (**nur** diese Site; Rest nginx-Plugin) |
| Timer | `certbot.timer`, `OnCalendar=*-*-* 00,12:00:00`, `Persistent=true` |

**`--non-interactive` würfelt vorab eine Wartezeit von bis zu fünf Minuten**
(„random delay"). Das ist kein Hänger, das ist Absicht. Wer nach 30 Sekunden
aufgibt, sieht einen laufenden Prozess, eine gehaltene Lock-Datei
(`/var/lib/letsencrypt/.certbot.lock`) und hält alles für defekt. Also:
hintergrundstarten, Datei schreiben lassen, später abholen.

Nach einer echten Erneuerung liefert nginx das neue Zertifikat **nicht von
allein** aus, wenn die Dateien schon vor dem Reload getauscht wurden:
`sudo systemctl reload nginx`.

Prüfen, immer von außen, nicht auf dem Server:

```bash
echo | openssl s_client -connect elmarhepp.de:443 -servername elmarhepp.de 2>/dev/null \
  | openssl x509 -noout -dates
echo | openssl s_client -connect elmarhepp.de:443 -servername elmarhepp.de 2>/dev/null \
  | grep 'Verify return code'      # muss 0 (ok) sein
```

`certbot certificates` allein genügt **nicht** — es zeigt die Datei auf der
Platte, nicht was nginx ausliefert. Im November war das neue Zertifikat auf der
Platte gültig, während die Leitung noch das abgelaufene zeigte.



## 7. Nie ohne Rückfrage

- **Reboot, Shutdown, `systemctl restart nginx`** — betrifft alle 20 Domains.
  Ausnahme: du hast §5 durchlaufen und der Host ist nachweislich weg.
- **`nft flush ruleset`, `iptables -F`** — du öffnest oder schließt dich aus.
- **`rsync --delete` ohne vorherigen Dry-Run** in Verzeichnisse, die nicht
  `/var/www/elmarhepp-root` sind.
- **`certbot delete`, `rm` auf `/etc/letsencrypt/`** — Zertifikat weg ist
  Zertifikat weg.
- **Änderungen an `sites-enabled/*` anderer Apps** — anderes Repo, andere Regeln.
- **`.env`, `legal-config.js`, `/etc/elmarhepp/legal.env`** lesen und ausgeben:
  ladungsfähige Anschrift, personenbezogen.

## 8. Prüfliste nach jeder Änderung

```bash
# Von außen, gebündelt:
curl -sI https://elmarhepp.de/ | head -1                       # 200
curl -sI https://www.elmarhepp.de/ | head -1                   # 301
curl -sI https://elmarhepp.de/impressum | head -1              # 200, nicht Startseite
curl -sI https://elmarhepp.de/scripts/generate-legal-config.sh | head -1  # 404
curl -sI https://elmarhepp.de/.env | head -1                   # 404
curl -s  https://elmarhepp.de/legal-config.js | head -3        # echte Werte
echo | openssl s_client -connect elmarhepp.de:443 -servername elmarhepp.de 2>/dev/null \
  | grep 'Verify return code'                                  # 0 (ok)
```

Nach Änderungen an der Site-Config zusätzlich, **bevor** du aufhörst:

```bash
ssh elmarhepp 'grep -q "^    location ^~ /.well-known/acme-challenge/" \
  /etc/nginx/sites-available/elmarhepp-root.conf && echo "ACME ok" || echo "ACME FEHLT"'
```

> **Statuscode allein täuscht.** Der SPA-Fallback liefert für *jeden* unbekannten
> Pfad `index.html` mit `200`. `/docs/AGENTENREGELN.md` gibt `200` — und enthält
> HTML, nicht die Datei. Bei „ist das erreichbar/gesperrt?" immer auch
> `Content-Type` und Größe prüfen: `curl -sI <url> | grep -iE 'content-type|content-length'`.
> Echte Sperre ist `404`, echter Fehltreffer ist `200` + `text/html` + 13057 Bytes.

Nach Eingriffen am Zertifikat, einmal pro Vorfall genügt:

```bash
ssh elmarhepp 'sudo certbot renew --cert-name elmarhepp.de --dry-run --non-interactive > /tmp/dry.log 2>&1; echo "exit:$?" >> /tmp/dry.log'
# später: ssh elmarhepp 'grep -E "simulated|exit:" /tmp/dry.log'
```

## 9. Wie ein Bericht endet

Nicht „sollte funktionieren". Immer: **was du geprüft hast, mit welchem Befehl,
mit welchem Ergebnis** — und was noch offen ist. Zwei Befehle, die den
Unterschied zwischen Vermutung und Beleg machen:

```bash
echo | openssl s_client -connect elmarhepp.de:443 -servername elmarhepp.de 2>/dev/null \
  | openssl x509 -noout -dates
curl -sI https://elmarhepp.de/ | head -1
```

Wenn du etwas nicht prüfen konntest, weil der Zugang weg war: das sagen, nicht
überspringen.

## 10. Chronik — was konkret schiefging

| Datum | Was | Lehre |
|---|---|---|
| 16.08.2026 | `README.md`, `Makefile`, `docs/` lagen im öffentlichen Webroot (`200`) | §3: `--exclude` **und** nginx-Sperre, beides |
| 04.11.2026 | Zertifikat läuft ab, unbemerkt 11 Tage | §6: von außen prüfen, nicht nur `certbot certificates` |
| 15.11.2026 | Agent baute dutzende Einzelverbindungen, Host antwortete auf keinem TCP-Port; Reboot nötig | §2: bündeln; §5: Gegenprobe vor „Server tot" |
| 15.11.2026 | Nach Erneuerung lieferte nginx weiter das alte Zertifikat | §6: `reload` nach Zertifikatstausch, Ergebnis von außen prüfen |
| 15.11.2026 | `curl` auf gelöschte Datei lieferte `200` (Cache) | §5: `Cache-Control: no-cache` bei Löschprüfungen |

