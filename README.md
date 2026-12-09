# FlexRep 4.0

FlexRep aggiorna **Allenamento 3.0** a partire da `allenamento-github-v3.zip`. La scheda propone quattro allenamenti, con 26 movimenti e una seduta facoltativa a intensità moderata.

| Allenamento | Movimenti | Serie iniziali |
| --- | ---: | ---: |
| Dorso e bicipiti | 6 | 18 |
| Gambe e richiamo upper | 7 | 21 |
| Petto, spalle e tricipiti | 7 | 22 |
| Gambe e addominali (facoltativo) | 6 | 18 |

## Uso

- Apri un riquadro nella **Scheda** e scegli una variante. Parti dalla prima serie, con il peso prima delle ripetizioni. A corpo libero parti dalle ripetizioni. FlexRep propone lo stesso peso e una ripetizione in meno a ogni serie successiva, fino a 1.
- Puoi correggere le proposte. Per salvare meno serie, svuota le ripetizioni della prima serie che vuoi lasciare fuori. **Salva serie** registra nello storico le serie compilate in ordine. Per correggere la sessione attiva, modifica i valori e salva di nuovo oppure usa **Annulla ultima serie salvata**.
- **Modifica scheda** permette di rinominare la routine, aggiungere, riordinare o rimuovere allenamenti e movimenti, decidere quali sedute sono facoltative e impostare le serie di base. Ogni account può partire dalla scheda iniziale e salvare la propria versione. Lo storico degli esercizi rimossi resta disponibile in **Progressi**.
- Un profilo nuovo parte con la scheda vuota. Dopo l’accesso, **Crea scheda** apre l’editor. Puoi aggiungere un allenamento a mano oppure scegliere **Scarica modello Excel**. Nel file compila il nome della scheda e dei giorni, poi scegli il giorno e il movimento nei menu del foglio **Movimenti**. I codici e i riferimenti si compilano automaticamente. I menu dei movimenti usano il catalogo nascosto.
- Se hai già una scheda, **Modifica scheda → Scarica la mia scheda Excel** esporta la versione salvata. I riferimenti conservano i collegamenti allo storico quando rinomini o riordini gli allenamenti. I nuovi movimenti ricevono un riferimento quando importi il file.
- **Importa scheda Excel** carica una bozza nell’editor. Controllala e scegli **Salva scheda** per applicarla al profilo aperto.
- **Nuova settimana** e **Azzera giorno** avviano nuove sessioni. Esercizi scelti, bozze e serie già registrate restano nel diario. Avvia una nuova sessione quando ripeti la stessa seduta prima del reset settimanale.
- In **Progressi** trovi le sessioni per esercizio, il record, le ripetizioni al carico dell’ultima seduta, il volume esterno e il massimale stimato dove applicabili. Per i manubri registra il peso per manubrio. Il volume è calcolato sul peso dei due manubri. L’1RM stimato è per manubrio e usa le serie da 1–10 ripetizioni. A corpo libero il grafico segue le ripetizioni. Per gli esercizi assistiti segue l’assistenza minima.
- In **Archivio** cerca le varianti, aggiungi preferiti o crea un esercizio personale. I preferiti compaiono per primi nel selettore della scheda.
- In **Impostazioni** scegli il tema. **Automatico** segue il sistema anche ad app aperta. La preferenza resta sul dispositivo.

## Pubblicazione su GitHub Pages

1. Carica i file di questa cartella direttamente nella radice di un repository GitHub sul branch `main`, incluso `.nojekyll`. Per aggiornare la 3.0 puoi usare lo stesso repository e lo stesso indirizzo.
2. In **Settings → Pages**, seleziona **Deploy from a branch**, poi `main` e `/ (root)`. Apri l’indirizzo HTTPS riportato da GitHub Pages. I percorsi sono relativi e funzionano anche su `https://<utente>.github.io/<repository>/`. [Impostazioni di pubblicazione di GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. Apri FlexRep con una connessione almeno la prima volta, così il browser può scaricare i file per l’uso offline. In Chrome o Edge usa **Installa FlexRep** quando disponibile. Su iPhone, apri FlexRep in Safari e seleziona **Condividi → Aggiungi alla schermata Home**.
4. Per aggiornamenti ai file dell’app, cambia il suffisso di `cacheName` in `sw.js` prima di pubblicare. Dopo che il browser scarica una nuova versione, chiudi le vecchie schede per attivarla.

## Firebase e accesso Google

La configurazione iniziale abilita il diario locale. Per attivare i profili sincronizzati servono un progetto Firebase e la configurazione della relativa app Web.

1. Crea un progetto nella console Firebase e aggiungi un’app **Web** da **Impostazioni progetto → Le tue app**. Copia il relativo oggetto `firebaseConfig` in `firebase-config.js` sostituendo `null`. Usa le impostazioni client della console. Account di servizio, chiavi private e token amministrativi devono restare fuori dal repository. [Configurazione del client Firebase](https://firebase.google.com/docs/web/setup)
2. In **Authentication → Sign-in method**, abilita **Google** e scegli l’email di supporto del progetto. Tra i **Domini autorizzati** aggiungi il solo host di GitHub Pages, per esempio `<utente>.github.io`, oppure il dominio personalizzato. Per le prove in locale aggiungi esplicitamente l’host che usi, come `localhost` o `127.0.0.1`. [Accesso con Google su Web](https://firebase.google.com/docs/auth/web/google-signin)
3. Crea il database **Cloud Firestore** in modalità produzione e pubblica il contenuto di `firestore.rules` nella scheda **Rules**. Per aggiornare un sito già configurato, pubblica le regole aggiornate prima dei file su GitHub Pages. Se usi la CLI da questa cartella, esegui `firebase deploy --only firestore:rules --project ID_PROGETTO` con l’ID reale. [Regole di accesso Firestore](https://firebase.google.com/docs/firestore/security/get-started)
4. Ripubblica GitHub Pages. Da **Impostazioni → Accedi con Google**, ciascuno usa il proprio account. Prova con due profili browser e due account, poi registra una serie in uno dei due e verifica che compaia solo nel suo diario.

**Accedi con Google** apre Google nella stessa scheda. Imposta `googleOAuthClientId` in `firebase-config.js` con l’ID pubblico del client Web usato da Firebase Authentication. In **Google Auth Platform → Client**, apri quel client e aggiungi agli **URI di reindirizzamento autorizzati** l’indirizzo HTTPS di `google-callback.html`. Per questa installazione è `https://guidoschee.github.io/allenamento/google-callback.html`. Il ritorno nella stessa scheda usa il token di identità Google, che Firebase verifica per accedere al profilo. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/reference) · [Accesso Google con credenziali Firebase](https://firebase.google.com/docs/auth/web/google-signin#advanced-handle-the-sign-in-flow-manually)

### Come vengono salvati i dati

- IndexedDB conserva le modifiche sul dispositivo e una coda per il profilo attivo. Firestore conserva i record in `users/{uid}/records/{id}`. Le regole limitano lettura e scrittura al proprietario del percorso.
- Ogni serie, preferito, scelta di variante e record di storico ha una chiave indipendente. In caso di modifiche concorrenti sullo stesso record prevale la revisione più recente secondo l’orologio del dispositivo, con un criterio stabile in caso di parità. Firestore verifica ciascun aggiornamento in transazione e la coda locale rimane in attesa in caso di errore o assenza di rete.
- Il primo accesso Google richiede una connessione. Un profilo già aperto può riaprire l’app offline. Al ritorno della rete, le modifiche in attesa si sincronizzano per quello stesso account. In caso di uscita, il diario visibile torna al profilo locale.
- Il profilo locale è indipendente dai profili Google. Per trasferirlo, esporta un backup mentre sei nel profilo locale, accedi all’account di destinazione e importa il file. Su un dispositivo condiviso, usa profili browser distinti se vuoi tenere separati anche i diari locali.

## Backup e aggiornamento dalla 3.0

Da **Impostazioni → Esporta .xlsx** scarichi un backup del profilo aperto, compresa la scheda personale. Il foglio **Storico** è consultabile in Excel. Il ripristino usa i fogli **Backup** e **Dati**. L’importazione aggiunge i record mancanti e preserva quelli già presenti, compresa la settimana attiva di un diario esistente. Ripetere lo stesso import mantiene un’unica copia di ogni record. Il limite è 16 MB e 100.000 record per backup.

Sul precedente indirizzo della 3.0 e nello stesso browser, FlexRep recupera le spunte attive nel profilo locale al primo avvio. Compaiono come **Spunta 3.0** fino al reset. La 3.0 registrava solo spunte per movimento, quindi non ci sono pesi, ripetizioni o date da trasferire nello storico. Se passi a un indirizzo nuovo, il browser tiene separati i dati dei due indirizzi.

## Aggiornare l’archivio degli esercizi

Il foglio **Esercizi** di `esercizi.xlsx` contiene 82 varianti iniziali. FlexRep legge direttamente il file pubblicato. Per aggiungere una riga, copia il codice **Movimento** e il **Muscolo** da una variante compatibile già presente.

| Colonna | Valore |
| --- | --- |
| ID | Identificatore testuale univoco. Usa lettere minuscole, numeri e trattini. Mantienilo quando rinomini un esercizio. Il prefisso `custom-` è riservato. |
| Muscolo | Gruppo muscolare associato al movimento |
| Movimento | Codice dello slot compatibile, per esempio `chest-horizontal` |
| Esercizio | Nome mostrato nella scheda |
| Attrezzo | Attrezzatura usata |
| Carico | `total`, `dumbbell`, `bodyweight`, `assisted` o `added` |

Crea un nuovo ID per una variante con una modalità di carico diversa. Lo storico e i preferiti fanno riferimento all’ID anche se cambia il nome.

## Prove in locale

Serve Node.js. Dalla radice del progetto, esegui `node tests/serve.js` e apri `http://127.0.0.1:4173/FlexRep/`. Per provare l’accesso locale usando `localhost`, puoi aprire `http://localhost:4173/FlexRep/` sullo stesso server.

- `npm test` controlla la scheda, l’archivio Excel, i reset, i calcoli e l’andata e ritorno del backup.
- `node tests/browser.js` collauda i flussi in Chromium con Playwright disponibile. Puoi indicarne il percorso con `FLEXREP_PLAYWRIGHT` e il browser con `FLEXREP_BROWSER`.
- `node tests/firestore.js` controlla le regole per due UID, la validazione e gli aggiornamenti concorrenti con Java e l’emulatore Firestore indicato in `FLEXREP_FIRESTORE_JAR`. Impostando anche `FLEXREP_PLAYWRIGHT`, verifica la sincronizzazione tra dispositivi e l’invio delle modifiche fatte offline usando identità di prova. [Emulatore Firestore](https://firebase.google.com/docs/firestore/security/test-rules-emulator)

La configurazione Google e Firestore del progetto effettivo va verificata dopo la pubblicazione.

