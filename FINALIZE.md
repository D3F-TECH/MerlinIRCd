# Things to Do – Finalizing Prod v1 Roadmap

## 10.4 Channel Modes

- +m – Moderated channel.
- +n – No external messages.
- +v – Voice.
- Kaikkien käytössä olevien moodien CHANNEL_STATE-synkronointi.
- MODE-muutosten reconnect-synkronointi.
- MODE-toimintojen monipalvelintestaus.
- Useiden kanavien samanaikainen MODE-synkronointi.
- Virheellisten moodikirjainten ja parametrien käsittely.
- Operaattori poistaa omat oikeutensa.
- Oikeuksien antaminen kanavan ulkopuoliselle käyttäjälle.
- Tavallisen käyttäjän MODE-muutosyritys.
- Tuntemattomat moodikirjaimet.
- Virheelliset MODE-parametrit.
- Remote-operaattorin oikeuksien tarkistus.
- +t – TOPIC-rajoitus ja operaattorioikeuden synkronointi kolmella palvelimella (TCP-integraatiotesti hyväksytty).

---

## 11. S2S Reliability

### 11.2 Message Deduplication & Replay Protection

- Deduplikoinnin toiminta reconnect-tilanteissa.
- Replay-hyökkäysten eston kattava todentaminen.

### 11.3 Sequence Recovery

- Sequence-numeroiden jatkuvuus reconnect-tilanteissa.
- Puuttuvien sekvenssien tunnistaminen.
- Sequence recovery -integraatiotestaus.

### 11.4 Connection Failure & Recovery

- **Viestin lähetyksen aikainen yhteyskatko:** sendTrackedFrame, ACK-timeout ja yhteyden sulkeminen on toteutettu. Erillinen testi, jossa yhteys katkeaa juuri lähetyksen aikana, puuttuu näytöstä.
- **Osittaisten verkkokatkojen jälkeinen palautuminen:** Palvelimen uudelleenkäynnistys, autentikointi, uudelleenyhdistäminen ja CHANNEL_STATE-synkronointi on testattu. Kaikkia osittaisen verkkokatkon tilanteita ei ole osoitettu.
- **Netsplit-tilanteiden hallinta:** Offline-tilan tunnistus ja yhteyksien siivous on olemassa. Varsinaisen netsplitin aikaisen verkon tilan erottelu ja yhdistäminen vaatii lisänäyttöä.
- **Ristiriitaisen verkkotilan tunnistaminen ja ratkaiseminen:** Origin-kohtaiset revisionumerot, vanhentuneiden päivitysten hylkäys, tilan snapshot ja rollback on toteutettu. Palautuksessa havaittiin revisionumero-ongelma.
- **Viestien silmukkareitityksen eston kattava validointi:** Reititys ja alkuperän säilyttäminen on toteutettu, mutta kattava silmukkareitityksen integraatiotesti ei ole tiedossa.

### 11.5 Protocol & Frame Validation

- **Virheellisten ja puutteellisten kehysten käsittely:** Parseri käsittelee keskeneräiset kehykset ja hylkää virheelliset sekä liian suuret syötteet. Kattava virhetilanteiden testinäyttö puuttuu.
- **Odottamattomat viestit eri yhteystiloissa:** 1 MiB parseriraja ja 64 KiB lukupala on toteutettu. Rajatapausten erillinen testikattavuus pitää vielä varmistaa.
- **Kaikkien S2S-pakettien alkuperän validointi:** Outbound-validointi ja yleinen incoming-validointi on toteutettu. Jokaisen frame-tyypin payload-/TLV-validoinnin kattavuudesta ei vielä ole näyttöä.
- ID-törmäysten käsittely ja validointi.

---

## 12. Authentication & Authorization

### 12.3 IRC Client Authentication

- IRC PASS / IRIS AUTH -komentojen käsittely.
  - IRIS AUTH -komento toteutettu ja kytketty komentoreitittimeen.
  - PASS ei kuulu sovittuun käyttäjäautentikoinnin toteutukseen.
- Rekisteröitymisen ja tunnistautumisen oikea järjestys.
  - AUTH-tilan tarkistukset ja NICK/USER-vaatimukset toteutettu.
  - Komentojen järjestys on vielä varmistettava oikealla verkkoyhteydellä.
- Vieraskäytön palvelinasetukset.
  - Vierasrekisteröityminen toimii oletusmallissa.
  - Erillisen palvelinasetuksen toiminta on vielä varmistettava.
- Tavallisten IRC-clienttien yhteensopivuustestit.
- IRIS Authentication Protocol -testit.

**Seuraavaksi:**

- TLS-yhteyden AUTH-kirjautuminen.
- NICK/USER-rekisteröityminen kirjautumisen jälkeen.
- Tavallisen TCP-vierasrekisteröitymisen varmistaminen.
- Oikeiden IRC-clienttien yhteensopivuustestit.

**Rekisteröitymisen toimintamalli:**

```text
              IRC CLIENT CONNECT
                      |
                 NICK + USER
                      |
             +--------+--------+
             |                 |
       Tavallinen client   IRIS-yhteensopiva
             |                 |
           GUEST            AUTH LOGIN
             |                 |
             |             AUTHENTICATED
             |                 |
             +--------+--------+
                      |
                  REGISTERED
                      |
                  IRC NETWORK
```

| Ominaisuus | Toiminta |
|---|---|
| Vieraskäyttö | Sallittu |
| Käyttäjätilit | Valinnainen kirjautuminen |
| Tavallinen IRC-client | NICK + USER toimii kuten ennen |
| IRIS-yhteensopiva client | Voi tunnistautua omalla AUTH-protokollalla |
| Käyttäjätilien luonti | Palvelimen ylläpidon kautta |
| Tunnistautumisen pakottaminen | Palvelinasetuksella myöhemmin käyttöön otettavissa |

### 12.4 IRC Operator Authentication (OPER)

- OPER-komennon toteutus.
- Operaattoritunnistetietojen hallinta.
- Operaattoriksi tunnistautuminen.
- Virheellisten operaattoritunnusten hylkääminen.
- Operaattorioikeuksien myöntäminen ja poistaminen.
- Operaattorioikeuksien tarkistus komentojen yhteydessä.

### 12.5 User & Channel Authorization

- IRC-käyttäjien yleisten oikeuksien tarkistus.
- Channel MODE -muutosten oikeuksien kattava tarkistus.
- Remote-clientien oikeuksien tarkistus.
- Remote operator -oikeuksien yhdenmukaisuus.
- Luvattomien toimintojen hylkääminen monipalvelinympäristössä.

---

## 13. Connection Security

### 13.1 TLS

- IRC-clientien TLS-yhteydet. TLS-palvelin portissa 6697 toteutettu. Manuaalinen yhteystesti ja IRC-rekisteröinti vielä varmistettava.
- S2S-yhteyksien TLS-suojaus. S2S-politiikassa requireTLS ja yhteyden TLS-tilan välitys ovat olemassa. Kokonaisvaltainen todentaminen puuttuu.
- TLS-vaatimusten tarkistus yhteyden muodostuksessa. S2S-valtuutus tarkistaa TLS-vaatimuksen (NETWORK_REQUIRES_TLS, LOCAL_POLICY_REQUIRES_TLS). IRC-clientien pakollisen TLS:n politiikka on vielä rajallinen.
- Sertifikaattien validointi. IRC-palvelin lataa sertifikaatin ja avaimen. Varsinaisen sertifikaattien validointipolitiikan kattavasta testauksesta ei ole näyttöä.
- Suojaamattomien yhteyksien käytännöt. IRC TCP 6667 on edelleen käytössä TLS-portin rinnalla. S2S:n requireTLS-politiikka on olemassa, mutta käytäntöjen kattavuus on varmistettava.

### 13.2 Certificate Management

- Sertifikaattien luonti. Sertifikaattien generoinnista ei ole vahvistettua automaattista toteutusnäyttöä.
- Sertifikaattien uusinta. Automaattista tai hallittua uusintaprosessia ei ole vahvistettu.
- Sertifikaattien peruutus. Peruutusmekanismia ja sen vaikutusta aktiivisiin yhteyksiin ei ole todennettu.
- Sertifikaattien elinkaaren hallinta. Luonti-, uusinta-, voimassaolo- ja peruutusprosessia ei ole osoitettu kokonaisuutena.
- Virheellisten ja vanhentuneiden sertifikaattien hylkääminen. TLS:n sertifikaattilataus on olemassa, mutta validoinnin kattavasta testinäytöstä ei ole tietoa.

### 13.3 Credential & Key Management

- Keskitetty credential management.
- Salaisuuksien turvallinen pysyvä tallennus.
- Key rotation.
- Vanhojen avainten mitätöinti.
- Nonce- ja istuntokohtainen tunnistus erillisenä mekanismina.
- Tunnistetietojen turvallinen käsittely yhteyksissä. AUTH-toteutuksessa on Argon2id, TLS-vaatimus, geneeriset virheilmoitukset ja yritysrajoitus. Kokonaisvaltainen yhteystason todentaminen on kesken.

### 13.4 Connection Protection & Logging

- Yhteysmäärien rajoitukset.
- Tunnistautumisyritysten rajoittaminen.
- Secure logging -tarkistus.
- Salaisuuksien, tokenien ja tunnistetietojen poistaminen lokeista.
- Connection lifecycle – Yhteyden sulkeminen, reconnect ja resurssien siivous testattu.

---

## 14. CTCP ACTION (/me)

CTCP ACTION mahdollistaa IRC-clientin `/me`-toiminnon, jolla käyttäjä lähettää toimintaa kuvaavan viestin tavallisen tekstiviestin sijaan.

### 14.1 Implementation & Validation

- CTCP ACTION yksityisviestinä.
- CTCP ACTION kanavaviestinä.
- Tyhjän ACTION-viestin käsittely.
- CTCP-ohjausmerkkien validointi ja käsittely.
- ACTION-viestien oikea välitys S2S-verkon kautta.
- Tavallisen PRIVMSG-toiminnan säilyminen.
- CTCP ACTION -toiminnan yhteensopivuustestaus IRC-clientien kanssa.

---

## 15. REVISION – Hajautetun kanavatilan versionhallinta

### 15.1 Toteutus

- Revision-numeroinnin toteutus.
- Revision-version hyödyntäminen CHANNEL_STATE-synkronoinnissa.
- Vanhentuneiden CHANNEL_STATE-päivitysten tunnistaminen ja hylkääminen.

### 15.2 Ristiriitojen ratkaisu

- Samanaikaisten muutosten ristiriitojen tunnistaminen.
- Eri palvelimilla tehtyjen muutosten ratkaiseminen.
- Kanavatilan auktoritatiivisen version määrittely.

### 15.3 Palautuminen ja testaus

- Revision-version säilyminen reconnect-tilanteessa.
- Revision-validointi verkon palautumisen yhteydessä.
- Vanhentuneen tilan torjunnan kolmen palvelimen integraatiotesti.
- Samanaikaisten kanavamuutosten ristiriitatesti.


Huomioitava erityisesti NODEjs:ssä:
1. Event Loopin tukkiminen (DoS): Koska Node.js on yksisäikeinen, raskas syötteen jäsentäminen (Parser), monimutkaiset säännölliset lausekkeet (ReDoS) tai valtavat viestipuskurit voivat jumittaa koko palvelimen kaikilta käyttäjiltä.
2. Syötteiden ja erotinmerkkien validointi (Parser → Validation): Rivinvaihtojen (\r\n) ja muiden ohjausmerkkien tiukka suodatus on kriittistä, jottei käyttäjä voi injektoida ylimääräisiä IRC- tai S2S-komentoja viestien sisään.
3. S2S-protokollan todennus ja tilan synkronointi: Koska IRIS-S2S hoitaa kättelyn (Handshake), todennuksen ja verkon tilan synkronoinnin, on tärkeää varmistaa, ettei yksittäinen komento tai katkennut yhteys jätä palvelinten tilaa (esim. kanavaoperaattorioikeuksia tai nimimerkkejä) ristiriitaiseksi (desync).
4. Riippuvuudet (package.json): Mahdolliset ulkoiset npm-paketit ja niiden tietoturvapäivitykset.
