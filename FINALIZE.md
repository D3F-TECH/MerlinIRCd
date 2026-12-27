# things to do list – Finalizing prod v1 Roadmap

### BUGs
fail 3:
- three-server-tcp-integration-test.js
- three-server-topic-tcp-integration-test.js
- three-server-kick-test.js

## S2S CHANNEL_STATE – synkronoinnin toimintamalli ja tunnettu ongelma

### Vastuut

CHANNEL_STATE välittää palvelimien välillä kanavan tilannekuvan:
- jäsenet
- palvelinlista
- topic
- omistajuus
- operaattorit ja voiced-oikeudet
- kanavamoodit ja muut tilatiedot

Käsittelijä soveltaa vastaanotetun tilan NetworkManageriin ja
välittää kanonisen tilan edelleen muille yhteydessä oleville palvelimille.

### Tunnistettu synkronointiongelma

READY-käsittelijä käynnistää yhteyden muodostuttua synkronoinnin:

1. registerRemoteServer()
2. syncClients()
3. syncChannels()

Kutsujärjestys takaa, että saman TCP-yhteyden CLIENT-kehykset
lähetetään ennen CHANNEL_STATE-kehyksiä. TCP-vastaanotto käsittelee
kehykset järjestyksessä.

Tämä ei kuitenkaan takaa, että lähettäjän koko kolmipalvelinverkon
asiakas- ja kanavatila olisi jo muodostunut.

syncChannels() muodostaa lähetettävän jäsenlistan paikallisen
NetworkManagerin senhetkisestä verkkokanavan tilasta. Tämä näkymä
voi olla vielä osittainen, vaikka suora S2S-yhteys olisi READY-tilassa.

### MERGE ja REPLACE

CHANNEL_STATE-käsittelijän nykyinen toimintamalli korvaa aiemman
kanavatilan vastaanotetulla tilannekuvalla.

Tämä on oikein vain, jos vastaanotettu viesti on täydellinen ja
auktoritatiivinen tilannekuva.

Jos osittainen tilannekuva käsitellään täydellisenä:
- aiemmin tunnettuja jäseniä voi poistua
- palvelinlista voi muuttua virheellisesti
- operaattori- ja voiced-oikeuksia voi kadota
- topic- ja MODE-toimintojen validointi voi epäonnistua
- edelleen välitetty virheellinen tila voi levitä koko verkkoon

Tämä selittää, miksi CHANNEL_STATE-resynkronoinnin korjaus voi
samanaikaisesti vaikuttaa TCP-, TOPIC-, KICK- ja muihin
kanavatoimintojen testeihin.

### Erillinen tilan ylikirjoitus

NetworkManagerin updateChannelState() kutsuu updateState()-metodia.

Nykyinen update-state.js asettaa kanavan tilaksi aina:
- empty, jos jäsenmäärä on nolla
- active, jos jäsenmäärä on suurempi kuin nolla

Tämä ylikirjoittaa CHANNEL_STATE-viestistä aiemmin asetetun
channel.state-arvon. Vastaanotetun tilan semantiikka ei siten
säily nykyisessä käsittelyketjussa.

### Korjausperiaatteet

CHANNEL_STATE-synkronoinnin jatkokehityksessä on ratkaistava:

1. Miten täydellinen kanavatilannekuva erotetaan osittaisesta
   päivityksestä.
2. Milloin palvelin saa lähettää täydellisen tilannekuvan.
3. Miten CLIENT_STATE-riippuvuudet ja koko verkkotopologian
   synkronoinnin valmistuminen varmistetaan.
4. Kuka on kanavan tilan auktoritatiivinen omistaja.
5. Miten vanhempi tai osittainen tilannekuva estetään
   ylikirjoittamasta uudempaa tilaa.
6. Miten topic, jäsenyydet, palvelinlista ja oikeudet säilyvät
   keskenään johdonmukaisina.
7. Miten NetworkManager säilyttää vastaanotetun kanavan tilan
   muuttamatta sitä automaattisesti active/empty-arvoksi.

   Korjausten tulee läpäistä vähintään:

- channel-state-ownership-test.js
- channel-state-handler-error-test.js
- channel-state-resync-test.js
- three-server-tcp-integration-test.js
- three-server-topic-tcp-integration-test.js
- three-server-kick-test.js


## KICK – kolmen palvelimen TCP-testin ongelman syy

**Testi:** `three-server-kick-test.js`  
**Tila:** Ongelman syy tunnistettu, korjaus avoinna.

 Havaittu ongelma:

KICK-viesti välittyy kolmen palvelimen verkossa oikein:

1. `iris-01` lähettää KICK-viestin palvelimelle `iris-02`.
2. `iris-02` välittää saman viestin palvelimelle `iris-03`.
3. `iris-03` käsittelee KICKin ja poistaa kohdeasiakkaan kanavalta.

KICKin jälkeen verkossa saapuu kuitenkin vanha `CHANNEL_STATE`-tilannekuva, joka sisältää edelleen poistetun asiakkaan.

Juurisyy:

`CHANNEL_STATE` käsittelee saapuvan tilannekuvan kanavan täydellisenä tilan korvaavana päivityksenä. Nykyisessä protokollassa ei ole käytössä revisionumeroa tai muuta järjestysmekanismia, jolla vastaanottaja voisi tunnistaa vanhentuneen tilannekuvan.

Tämän seurauksena vanha `CHANNEL_STATE` voi palauttaa KICKillä poistetun asiakkaan kanavan jäseneksi.

Ongelma liittyy eri yhteyksien ja palvelinten välillä kulkevien tilapäivitysten järjestykseen. TCP takaa järjestyksen yksittäisen yhteyden sisällä, mutta ei takaa tapahtumien globaalia järjestystä koko palvelinverkossa.

 Korjauksen vaatimukset:

- Vanha `CHANNEL_STATE` ei saa kumota uudempaa KICK-tapahtumaa.
- KICKin pitää poistaa jäsen kaikilta palvelimilta.
- Myöhempi hyväksytty JOIN saa lisätä asiakkaan takaisin kanavalle.
- KICK ei saa katkaista kohdeasiakkaan IRC-yhteyttä tai poistaa asiakasta palvelimen asiakasrekisteristä.
- Korjaus ei saa heikentää KICK-viestin alkuperän, oikeuksien tai kohdeasiakkaan validointia.

Tämä ongelma koskee `three-server-kick-test.js`-testissä havaittua kanavatilan synkronointia.


### 10.4 Channel Modes 
- 🟡 +m – Moderated channel.
- 🟡 +n – No external messages.
- 🟡 +v – Voice.
- 🟡 Kaikkien käytössä olevien moodien CHANNEL_STATE-synkronointi.
- 🟡 MODE-muutosten reconnect-synkronointi.
- 🟡 MODE-toimintojen monipalvelintestaus.
- 🟡 Useiden kanavien samanaikainen MODE-synkronointi.
- 🟡 Virheellisten moodikirjainten ja parametrien käsittely.
- 🟡 Operaattori poistaa omat oikeutensa.
- 🟡 Oikeuksien antaminen kanavan ulkopuoliselle käyttäjälle.
- 🟡 Tavallisen käyttäjän MODE-muutosyritys.
- 🟡 Tuntemattomat moodikirjaimet.
- 🟡 Virheelliset MODE-parametrit.
- 🟡 Remote-operaattorin oikeuksien tarkistus.
- 🟢 +t – TOPIC-rajoitus ja operaattorioikeuden synkronointi kolmella palvelimella (TCP-integraatiotesti).

---

## 2. S2S Reliability 🟡

S2S Reliability varmistaa palvelinten välisen viestinvälityksen luotettavuuden normaali- ja virhetilanteissa.

### 11.1 ACK & Message Delivery

- 🟢 ACK-kehysten lähetys ja vastaanotto.
- 🟢 ACK-timeout ja yhteyden sulkeminen.
- 🟢 ACK-timeoutin kolmen prosessin TCP-integraatiotesti.
- 🟡 ACK-viestien automaattinen uudelleenlähetys.
- 🟡 Viestien toimitustakuun kattava validointi.
- 🟡 ACK-, deduplikointi- ja retry-mekanismien yhteistoiminta.

### 11.2 Message Deduplication & Replay Protection

- 🟢 MessageId-pohjainen duplikaattien tunnistus on toteutettu.
- 🟡 Deduplikoinnin toiminta reconnect-tilanteissa.
- 🟡 Viestitunnistehistorian rajauksen ja elinkaaren validointi.
- 🟡 Replay-hyökkäysten eston kattava todentaminen.
- 🟡 Saman viestin uudelleenlähetyksen ja uuden viestin erottaminen.

### 11.3 Sequence Recovery

- 🟡 Virheellisten ja vanhentuneiden sequence number -arvojen käsittely.
- 🟡 Sequence-numeroiden jatkuvuus reconnect-tilanteissa.
- 🟡 Puuttuvien sekvenssien tunnistaminen.
- 🟡 Odottamattomien sekvenssien käsittely.
- 🟡 Sequence recovery -integraatiotestaus.

### 11.4 Connection Failure & Recovery

- 🟢 Reconnect ja yhteyden palautuminen.
- 🟢 CHANNEL_STATE recovery kolmella palvelimella.
- 🟢 NetworkState reconnect-korjaukset.
- 🟢 Server propagation -testit.
- 🟢 Aktiivisten yhteyksien käyttäminen reitityksessä.
- 🟡 Viestin lähetyksen aikainen yhteyskatko.
- 🟡 Vanhentuneiden reittitietojen poistaminen.
- 🟡 Samanaikaisten S2S-yhteyskatkojen käsittely.
- 🟡 Osittaisten verkkokatkojen jälkeinen palautuminen.
- 🟡 Netsplit-tilanteiden hallinta.
- 🟡 Ristiriitaisen verkkotilan tunnistaminen ja ratkaiseminen.
- 🟡 Viestien silmukkareitityksen eston kattava validointi.

### 11.5 Protocol & Frame Validation

- 🟡 Virheellisten ja puutteellisten kehysten käsittely.
- 🟡 Odottamattomien viestien käsittely eri yhteystiloissa.
- 🟡 Pakettien kokorajojen valvonta.
- 🟡 Kaikkien S2S-pakettien alkuperän validointi.
- 🟡 Kaikkien frame-tyyppien syötevalidoinnin kattavuus.
- 🟡 ID-törmäysten käsittely ja validointi.

---

## 12 Authentication & Authorization 

### 12.3 IRC Client Authentication 

- 🟡 IRC PASS / IRIS AUTH -komentojen käsittely.
  - IRIS AUTH -komento toteutettu ja kytketty komentoreitittimeen.
  - PASS ei kuulu sovittuun käyttäjäautentikoinnin toteutukseen.
- 🟢 Käyttäjätilien hallinta.
  - AccountStore toteutettu.
  - Ylläpitäjän luoma käyttäjätili testattu onnistuneesti.
- 🟢 Salasanojen turvallinen tallennus.
  - Argon2id-tiivistys toteutettu.
  - Salasanojen validointi ja tallennuksen käyttöoikeudet huomioitu.
- 🟢 Tunnistautumistilan hallinta.
  - UNAUTHENTICATED, AUTHENTICATING, AUTHENTICATED ja GUEST toteutettu.
- 🟡 Rekisteröitymisen ja tunnistautumisen oikea järjestys.
  - AUTH-tilan tarkistukset ja NICK/USER-vaatimukset toteutettu.
  - Komentojen järjestys on vielä varmistettava oikealla verkkoyhteydellä.
- 🟢 Virheellisten tunnistetietojen hylkääminen.
  - AuthService-testit kattavat virheelliset tunnistetiedot ja yleisen virheilmoituksen.
- 🟡 Vieraskäytön palvelinasetukset.
  - Vierasrekisteröityminen toimii oletusmallissa.
  - Erillisen palvelinasetuksen toiminta on vielä varmistettava.
- 🔴 Tavallisten IRC-clienttien yhteensopivuustestit.
- 🔴 IRIS Authentication Protocol -testit.

next: TLS-yhteyden AUTH-kirjautuminen, NICK/USER-rekisteröityminen kirjautumisen jälkeen, tavallisen TCP-vierasrekisteröitymisen varmistaminen sekä oikeiden IRC-clienttien yhteensopivuustestit.

                    IRC CLIENT CONNECT
                            |
                       NICK + USER
                            |
                 +----------+----------+
                 |                     |
           Tavallinen client     IRIS-yhteensopiva
                 |                     |
              GUEST               AUTH LOGIN
                 |                     |
                 |                AUTHENTICATED
                 |                     |
                 +----------+----------+
                            |
                       REGISTERED
                            |
                       IRC NETWORK

 Vieraskäyttö	Sallittu
Käyttäjätilit	Valinnainen kirjautuminen
Tavallinen IRC-client	NICK + USER toimii kuten ennen
IRIS-yhteensopiva client	Voi tunnistautua omalla AUTH-protokollalla
Käyttäjätilien luonti	Palvelimen ylläpidon kautta
Tunnistautumisen pakottaminen	Palvelinasetuksella myöhemmin käyttöön otettavissa

### 12.4 IRC Operator Authentication (OPER) 🔴

- 🔴 OPER-komennon toteutus.
- 🔴 Operaattoritunnistetietojen hallinta.
- 🔴 Operaattoriksi tunnistautuminen.
- 🔴 Virheellisten operaattoritunnusten hylkääminen.
- 🔴 Operaattorioikeuksien myöntäminen ja poistaminen.
- 🔴 Operaattorioikeuksien tarkistus komentojen yhteydessä.

### 12.5 User & Channel Authorization 🟡

- 🟡 IRC-käyttäjien yleisten oikeuksien tarkistus.
- 🟢 IRC operator -oikeuksien tarkistus.
- 🟢 Channel operator -oikeuksien tarkistus.
- 🟢 Voice-oikeuksien tarkistus.
- 🟡 Channel MODE -muutosten oikeuksien kattava tarkistus.
- 🟢 TOPIC-muutosten käyttöoikeudet.
- 🟡 Remote-clientien oikeuksien tarkistus.
- 🟡 Remote operator -oikeuksien yhdenmukaisuus.
- 🟡 Luvattomien toimintojen hylkääminen monipalvelinympäristössä.

---

## 4. Connection Security 🟡

### 4.1 TLS

- 🟡 IRC-clientien TLS-yhteydet.
TLS-palvelin portissa 6697 toteutettu. Manuaalinen yhteystesti ja IRC-rekisteröinti PASS.
- 🟡 S2S-yhteyksien TLS-suojaus.
S2S-politiikassa requireTLS ja yhteyden TLS-tilan välitys ovat olemassa. Kokonaisvaltainen todentaminen puuttuu.
- 🟡 TLS-vaatimusten tarkistus yhteyden muodostuksessa.
S2S-valtuutus tarkistaa TLS-vaatimuksen (NETWORK_REQUIRES_TLS, LOCAL_POLICY_REQUIRES_TLS). IRC-clientien pakollisen TLS:n politiikka on vielä rajallinen.
- 🟡 Sertifikaattien validointi
RC-palvelin lataa sertifikaatin ja avaimen. Varsinaisen sertifikaattien validointipolitiikan kattavasta testauksesta ei ole näyttöä.
- 🟡 Suojaamattomien yhteyksien käytännöt.
IRC TCP 6667 on edelleen käytössä TLS-portin rinnalla. S2S:n requireTLS-politiikka on olemassa, mutta käytäntöjen kattavuus on varmistettava.

### 4.2 Certificate Management

- 🟡 Sertifikaattien luonti.
Sertifikaattien generoinnista ei ole vahvistettua automaattista toteutusnäyttöä.
- 🟡 Sertifikaattien uusinta.
	Automaattista tai hallittua uusintaprosessia ei ole vahvistettu.
- 🟡 Sertifikaattien peruutus.
	Peruutusmekanismia ja sen vaikutusta aktiivisiin yhteyksiin ei ole todennettu.
- 🟡 Sertifikaattien elinkaaren hallinta.
	Luonti-, uusinta-, voimassaolo- ja peruutusprosessia ei ole osoitettu kokonaisuutena.
- 🟡 Virheellisten ja vanhentuneiden sertifikaattien hylkääminen.
TLS:n sertifikaattilataus on olemassa, mutta validoinnin kattavasta testinäytöstä ei ole tietoa.

### 4.3 Credential & Key Management

- 🔴 Keskitetty credential management.
- 🔴 Salaisuuksien turvallinen pysyvä tallennus.
- 🔴 Key rotation.
- 🔴 Vanhojen avainten mitätöinti.
- 🔴 Nonce- ja istuntokohtainen tunnistus erillisenä mekanismina.
- 🟡 Tunnistetietojen turvallinen käsittely yhteyksissä.
	AUTH-toteutuksessa on Argon2id, TLS-vaatimus, geneeriset virheilmoitukset ja yritysrajoitus. Kokonaisvaltainen yhteystason todentaminen on kesken.

### 4.4 Connection Protection & Logging

- 🟡 Yhteysmäärien rajoitukset.
- 🟡 Tunnistautumisyritysten rajoittaminen.
- 🟡 Secure logging -tarkistus.
- 🟡 Salaisuuksien, tokenien ja tunnistetietojen poistaminen lokeista.
- 🟢 Connection lifecycle – Yhteyden sulkeminen, reconnect ja resurssien siivous testattu.

---

## 5. CTCP ACTION (/me) 🟡

CTCP ACTION mahdollistaa IRC-clientin `/me`-toiminnon, jolla käyttäjä lähettää toimintaa kuvaavan viestin tavallisen tekstiviestin sijaan.

### 5.1 Implementation & Validation

- 🟡 CTCP ACTION yksityisviestinä
- 🟡 CTCP ACTION kanavaviestinä
- 🟡 Tyhjän ACTION-viestin käsittely
- 🟡 CTCP-ohjausmerkkien validointi ja käsittely
- 🟡 ACTION-viestien oikea välitys S2S-verkon kautta
- 🟡 Tavallisen PRIVMSG-toiminnan säilyminen
- 🟡 CTCP ACTION -toiminnan yhteensopivuustestaus IRC-clientien kanssa

-------------------------

## 6. REVISION eli Hajautetun kanavatilan versionhallinta

Tila: Siirretty myöhempään kehitykseen
Kohde: S2S-kanavatilan synkronointi

### 6.1 Mikä?

Toteuttaa kanavakohtainen versionhallinta, jolla estetään vanhentuneiden CHANNEL_STATE-viestien aiheuttamat virheelliset tilapäivitykset palvelinten välisessä synkronoinnissa, uudelleenyhdistämisessä ja verkon palautumisessa.
Tavoitteena on varmistaa kanavatilan luotettava synkronointi usean IRIS-palvelimen välillä.

### 6.2 Nykytilanne

Nykyinen S2S-arkkitehtuuri tukee kanavatietojen välittämistä palvelinten välillä.
Kanavatilan synkronoinnissa ei kuitenkaan vielä ole kattavaa hajautettua versionhallinta- ja ristiriitojen ratkaisumekanismia.
Vastaanotettu CHANNEL_STATE voi korvata paikallisen kanavatilan ilman luotettavaa tapaa varmistaa, onko saapuva tila uudempi tai onko verkossa tapahtunut samanaikaisia muutoksia.

### 6.3 Myöhemmin toteutettavat asiat

Seuraavat ominaisuudet siirretään myöhempään kehitykseen:

Kanavakohtainen tilan versionhallinta.
Vanhentuneiden CHANNEL_STATE-päivitysten tunnistaminen.
Eri palvelimilla samanaikaisesti tehtyjen muutosten ristiriitojen ratkaisu.
Version säilyttäminen tilan välityksessä palvelimelta toiselle.
Versionhallinta uudelleenyhdistämisen ja verkon palautumisen yhteydessä.
Kolmen palvelimen synkronointi- ja ristiriitatestit.

### 6.4 Ennen toteutusta ratkaistavat arkkitehtuurikysymykset

Ennen toteutusta on määriteltävä:

Versionhallintamalli: Käytetäänkö esimerkiksi Lamport-kelloa, kenttäkohtaista versionhallintaa vai muuta hajautettua ratkaisua?
Ristiriitojen ratkaisu: Miten eri palvelimilla samanaikaisesti tehdyt muutokset käsitellään?
Omistajuus: Vaikuttaako kanavan omistava palvelin siihen, kuka voi muuttaa tai julkaista kanavan auktoritatiivisen tilan?
Viestimuoto: Mitä versiotietoja CHANNEL_STATE-viesti sisältää?
Palautuminen: Miten versiot sovitetaan yhteen yhteyskatkon, uudelleenyhdistämisen ja tilan uudelleensynkronoinnin jälkeen?
Pelkkä numeerinen revision-laskuri ei yksin takaa oikeaa ristiriitojen ratkaisua tilanteessa, jossa useat palvelimet voivat muuttaa kanavatilaa itsenäisesti.
