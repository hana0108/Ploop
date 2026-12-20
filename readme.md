# Ploop

Ploop is an Ionic, Angular, and Capacitor app for nearby messaging. Profiles and conversation history are stored locally. There is no account system or cloud messaging. The Angular app has a WebSocket client that derives the server address from the page host and uses port `3000`; device discovery is the server's connected-client roster, not radio scanning.

## Current behavior

- The location and sensors screen uses Leaflet with OpenStreetMap tiles (an internet connection is required to load the map). The accelerometer prefers linear acceleration without gravity, falls back to acceleration including gravity when needed, and reports its sample interval.
- The app opens at the welcome screen. Continuing opens the local profile editor when no profile exists, or the inbox when one has already been saved.
- A local profile contains a name, an optional image, and a stable random device identifier. It is not a protected account and is not synchronized.
- Messages and conversation summaries are persisted locally. Conversations are derived from actual stored messages; no contacts or messages are preloaded. An outgoing message is shown as delivered only after the receiving client stores it and confirms receipt.
- The chat composer remains disabled unless the server confirms a session. Messages are persisted locally, and incoming server message IDs, sender details, text, and timestamps are retained.
- Search lists only registered clients reported by the server, and only clients marked available are offered for a session. No devices are fabricated.
- Search, session establishment, message transfer, and reconnect logic use the native browser WebSocket API through the transport boundary. No successful connection between separate physical devices has been verified.
- The client remembers the last peer and attempts to recreate the session after an unexpected disconnect or when the page returns to the foreground. iOS may suspend a browser/WebView in the background, so a web app cannot guarantee an always-on session.
- The Android application no longer requests radio-scanning or location permissions and does not register a platform transport plugin.

Existing data saved under one previous account namespace is migrated to local profile/history storage. When multiple account namespaces exist, Ploop leaves them untouched rather than merging data from different profiles. Those older namespaces remain on the device until the user decides how to handle them.

## Wireless compatibility findings

### Wi-Fi Aware

Apple documents Wi-Fi Aware as an infrastructure-free peer-to-peer technology for discovery, pairing, and secure connections without an access point or Internet. Apple lists iPhone 12 and later as supported hardware; the supplied iPhone 13 mini and iOS 27.2.1 meet that published device/OS family requirement.

An iOS app using the framework must be signed with the `com.apple.developer.wifi-aware` entitlement and declare its service names and publisher/subscriber roles under `WiFiAwareServices` in `Info.plist`. Apple's documented entitlement capabilities are `Publish` and `Subscribe`. This requires an iOS native implementation, signing/provisioning with the entitlement, and physical-device tests.

The official Windows API references checked for this work document Windows Wi-Fi Direct APIs, but do not document a corresponding Windows Wi-Fi Aware/NAN application API. The AX211's reported Wi-Fi Direct device/group-owner/client and P2P-discovery capabilities do not demonstrate Wi-Fi Aware support. No Windows-to-iPhone Wi-Fi Aware interoperability claim is justified, so Ploop does not implement that route.

### Wi-Fi Direct and local Wi-Fi networks

Wi-Fi Direct and Wi-Fi Aware are different technologies. An ordinary Windows Wi-Fi Direct group is not automatically discoverable or joinable by an iPhone as a native peer. Apple's Multipeer Connectivity and Wi-Fi Aware APIs do not turn an iPhone into a Windows Wi-Fi Direct peer.

Microsoft documents `WiFiDirectLegacySettings` as a mode that lets non-Wi-Fi-Direct clients connect to the access point advertised by a Windows Wi-Fi Direct device. In that arrangement, the iPhone would join as a regular Wi-Fi station and communicate over local IP; it would not be using Apple's Wi-Fi Aware or a native iOS Wi-Fi Direct API. Microsoft also documents that Mobile Hotspot and Wi-Fi Direct scenarios cannot run at the same time. This is a separate local-network compatibility experiment, not evidence that the iPhone can join a native Windows P2P group. It has not been run on this laptop.

A more portable transport boundary is a shared local Wi-Fi network with no WAN/Internet connection, such as a local router configured without Internet. The network source is separate from the messaging protocol and is not peer-to-peer. Windows Mobile Hotspot or a Windows-hosted local access point would need separate validation against this laptop's driver, Windows policy, and the iPhone; they are not assumed to work.

The reported AX211 support values establish Wi-Fi Direct/P2P capabilities only. They do not establish Wi-Fi Aware/NAN support, a supported standalone access point, a successfully created Windows group, or iPhone reachability.

## Proposed architecture

The Angular UI calls a transport-neutral `CommunicationService`. `PLOOP_TRANSPORT` is the injection boundary; the current provider is `WebSocketTransport`, which uses the browser WebSocket API and `StorageService`. The contracts in `src/app/services/transport.interface.ts` separate:

1. **Discovery** — obtain peers only from an actual local transport.
2. **Authorization** — explicitly approve or pair a peer before connecting.
3. **Session** — establish, report, and close a real connection.
4. **Message channel** — deliver messages and report transport errors.
5. **Conversation/persistence** — keep participants, timestamps, status, and history independent of transport.
6. **Presentation** — Angular renders service state without importing native networking APIs.

Current prototype path for a physical test:

```text
Windows laptop on the same local Wi-Fi router (no WAN required)
             |
Node.js `ws` server on 0.0.0.0:3000
             |
        WebSocket over TCP
             |
iPhone Capacitor WebView
             |
CommunicationService -> Angular UI
```

WebSockets provide bidirectional messages and framing over TCP; raw TCP would require a separately defined framing and session protocol. The app client connects to a fixed server address, registers the persistent local profile ID/name, requests the server roster, creates the server's immediate one-to-one session, and sends `{ type: 'message', text }`. The server assigns a message ID, forwards the message, and the receiving app acknowledges it only after local persistence; the sender then marks it delivered. If the receiver does not confirm within 15 seconds, the composer keeps the draft and reports the failure. The `devices` response lists clients registered with this server, not Wi-Fi scanning or automatic LAN discovery. The protocol has no remote peer-approval step.

## Experimental LAN WebSocket server

Run the server from the Ploop project directory with `npm run server`. It listens on `0.0.0.0:3000`. Open Ploop through the laptop's LAN address, for example `http://192.168.1.10:4200`; the WebSocket client derives `ws://192.168.1.10:3000` automatically. Windows Firewall must permit the connection.

The JSON protocol uses `register` (`id`, `name`), `devices`, `connect` (`peerId`), and `message` (`text`). A successful `connect` immediately creates a one-to-one session and sends `session` to both clients; repeating `connect` for the same peer returns the active session so a client can revalidate it. The server replies to a message with `message-queued`, forwards it only to the paired peer, and reports `message-delivered` only after that peer has stored the message and returned `message-ack`. A dropped client receives no message, while its peer receives `disconnected` and updated device lists. Device IDs must be unique while connected.

This is an experimental server, not authenticated or encrypted: a client on a reachable network can register a name/ID and request a session. Use only on a trusted local network, do not port-forward it, and do not treat the ID as authentication. The client remembers the last peer, retries discovery after an unexpected disconnect, and recreates the session when that peer is available. iOS may suspend browser networking while the app is in the background, so this is recovery behavior, not a guarantee of an always-on connection. The server has been verified with localhost WebSocket integration tests and the Angular client is tested with a controlled fake socket; neither is a test between separate devices.

Discovery and authorization should remain separate from connecting: a future prototype can discover a local service with Bonjour or show a QR code containing the host address and a short-lived pairing token. Bonjour discovery/local-network access requires the matching iOS local-network privacy declarations. A production pairing design still needs threat modeling, authenticated peer identity, key handling, and replay protection.

Wi-Fi Aware could be reconsidered only if a supported Windows API and compatible AX211 driver/firmware path are established. If that becomes available, it can be added as another `PloopTransport` without changing conversation screens.

## Physical tests still required

The local WebSocket transport is implemented but has not been physically verified between Windows and iPhone. Before claiming Windows/iPhone messaging works:

1. Put both devices on the same local Wi-Fi network; Internet access is not required, but the network must allow client-to-client traffic.
2. Start the server on the Windows laptop and open Ploop using the laptop's current LAN address; allow inbound TCP port 3000 only on the trusted local network in Windows Firewall.
3. Build/run Ploop on the iPhone, confirm its local-network permission if prompted, and verify the WebView derives and opens the server on port `3000`.
4. Confirm both real clients appear in the server roster, create a session, send messages in both directions, and test reconnect, app backgrounding, malformed input, and persistence.
5. Record actual platform, network, OS, driver, and error details. Do not treat adapter availability, roster visibility, or a local WebSocket send as proof that the peer received a message.

## Run and validate

From the project directory:

```powershell
npm install
npm start
```

Open the local URL printed by Angular. This runs the web UI; it cannot test native networking.

```powershell
npm run build
npm test -- --watch=false
npm run test:server
npm run server
npm run lint
npx cap sync android
```

The Android APK is built by the **Build Android APK** GitHub Actions workflow. Download `ploop-debug-apk` from the artifacts section of a successful workflow run; install `app-debug.apk` on an Android device. The APK includes the web build synchronized by Capacitor before Gradle packages it.

Opening/running Android additionally requires Android Studio and the Android SDK. Building/running iOS requires macOS and Xcode. The current development Windows environment did not have ADB or an iOS build toolchain available during this work.

## Verification completed

- `npm run build` — passed for the WebSocket client integration.
- `npm test -- --watch=false` — passed; includes profile/device-ID persistence, safe migration of one old local namespace, ambiguous-data preservation, and unavailable-transport behavior.
- `npm run test:server` — passed for local server protocol behavior.
- `WebSocketTransport` unit test — covers registration, discovery filtering, session confirmation, send envelope, incoming message mapping, and local persistence with a controlled socket.
- `npm run lint` — passed.
- `npx cap sync android` — passed; refreshed packaged web assets and confirmed the native plugin registry is empty.
- Browser check — welcome → profile → inbox → nearby-search navigation passed; the profile name and device identifier persisted after reload. Search correctly reports that no transport is active and displays zero discovered devices.

The build still reports the project's existing Browserslist warning for older browser targets. No device-to-device wireless test has been performed. The configured server URL is fixed in source and must be changed if the laptop's LAN address changes. An `Entregado` status means the receiving app stored and acknowledged that message; it does not mean a person read it.

## Official references

- [Apple: Wi-Fi Aware](https://developer.apple.com/documentation/wifiaware)
- [Apple: Adopting Wi-Fi Aware](https://developer.apple.com/documentation/wifiaware/adopting-wi-fi-aware)
- [Apple: Wi-Fi Aware entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.wifi-aware)
- [Apple: Connecting paired devices with Wi-Fi Aware](https://developer.apple.com/documentation/wifiaware/connecting-paired-devices)
- [Apple: Network framework](https://developer.apple.com/documentation/network)
- [Apple: Local network privacy](https://developer.apple.com/documentation/bundleresources/information-property-list/nslocalnetworkusagedescription)
- [Microsoft: WiFiDirectDevice](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectdevice)
- [Microsoft: WiFiDirectLegacySettings](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectlegacysettings)
- [Microsoft: WiFiDirectAdvertisement.LegacySettings](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectadvertisement.legacysettings)
- [Microsoft: WiFiDirectAdvertisementPublisher](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectadvertisementpublisher)
- [Microsoft: WiFiDirectAdvertisementPublisher.Start](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectadvertisementpublisher.start)
- [Intel: Wi-Fi 6E AX211 specifications](https://www.intel.com/content/www/us/en/products/sku/230078/intel-wifi-6e-ax211-160mhz/specifications.html)
- [Capacitor: Creating plugins](https://capacitorjs.com/docs/plugins/creating-plugins)
