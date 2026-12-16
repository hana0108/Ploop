# Ploop Wi-Fi Direct Legacy Diagnostic

This is a standalone C# UWP diagnostic for the Windows `WiFiDirectAdvertisementPublisher` API. It does not modify Ploop, use Bluetooth, start Mobile Hotspot, or join an existing Wi-Fi network.

## What Microsoft documents

Microsoft's official Windows-universal-samples Wi-Fi Direct C# project is a packaged UWP `AppContainerExe`. Its manifest declares the `proximity` device capability. Its advertiser scenario enables `IsAutonomousGroupOwnerEnabled`, enables `LegacySettings`, applies an SSID and a `PasswordCredential`, registers `StatusChanged`, and calls `Start()`. The sample also registers `WiFiDirectConnectionListener.ConnectionRequested` and creates a `WiFiDirectDevice` for a received request.

This diagnostic follows that API and app model. It declares only `DeviceCapability Name="proximity"`: it does not open a TCP/HTTP listener, so it does not request the sample's `internetClientServer` capability or any Bluetooth, location, or general Internet capability.

Legacy mode is Wi-Fi Direct group-owner operation configured to let non-Wi-Fi-Direct clients join the group as ordinary Wi-Fi clients. The iPhone test is therefore joining the group created by this Wi-Fi Direct publisher; it is not joining an existing router, using Apple's Wi-Fi Aware, or establishing a native iOS Wi-Fi Direct peer session.

## Diagnostic behavior

- Accepts a custom SSID and WPA2 passphrase. The passphrase is not logged or persisted.
- Sets `IsAutonomousGroupOwnerEnabled=true`, `LegacySettings.IsEnabled=true`, and the configured SSID/passphrase.
- Registers publisher and connection-listener events before starting the advertisement.
- Shows the initial, immediate, and event-reported publisher states (`Created`, `Started`, `Stopped`, or `Aborted`), plus the `WiFiDirectError` name and numeric value.
- Logs full exception text and HRESULT when a WinRT call throws.
- When Windows raises `ConnectionRequested`, displays the reported peer name and waits for the user to accept. It then displays `WiFiDirectDevice.ConnectionStatus` and the real endpoint pairs.

`Started` means Windows started publishing; it does not prove that an iPhone has joined. A received request and a `Connected` device status are separate evidence and must be obtained in an actual iPhone test. The app does not fabricate a peer or a connection.

## Build and run

The app requires Visual Studio with the **Universal Windows Platform development** workload and a Windows 10 SDK (the project targets SDK `10.0.22621.0`, minimum `10.0.19041.0`). Open `PloopWiFiDirectDiagnostic.sln`, select **Debug / x64**, then deploy and run from Visual Studio. The first deployment may require enabling Developer Mode and trusting the local development package certificate.

Keep the app in the foreground during the test. Microsoft documents that the publisher may stop when a UWP app is suspended if listen-state discoverability is `Normal`.

1. Start the publisher and record the displayed SSID and passphrase.
2. On the iPhone, open **Settings > Wi-Fi** and try to join that SSID with the passphrase.
3. Return to this app. If Windows reports a connection request, check the device name and choose **Accept**.
4. Preserve the complete app log and note separately whether the iPhone joined the network, whether `ConnectionRequested` fired, and the final `WiFiDirectDevice.ConnectionStatus`.
5. Stop the publisher after the test.

Windows Mobile Hotspot and Wi-Fi Direct cannot run simultaneously according to Microsoft's publisher documentation. This app does not control or start Mobile Hotspot; ensure it is not active before testing. No result should be interpreted as hardware incompatibility without the exact Windows status/error and a check for conflicting policy or radio use.

## Current machine observations

The environment in which this project was created reports:

- Intel Wi-Fi 6E AX211 160MHz, driver `23.60.1.2`.
- `netsh wlan show drivers` reports `Hosted network supported: No`.
- Visual Studio, MSBuild, and the Windows Kits SDK directory were not present, so this UWP project could not be built or deployed here.
- `dotnet build` was attempted and failed with `MSB4019`: `Microsoft.Windows.UI.Xaml.CSharp.targets` for the UWP project is missing. This is a missing UWP build toolchain, not a Wi-Fi Direct runtime result.
- No Wi-Fi Direct Legacy advertisement was started, and no iPhone connection was attempted. There are no runtime status/error results to report yet.

The `Hosted network` line is not a test of `WiFiDirectAdvertisementPublisher` Legacy mode and does not establish that the API will succeed or fail. The adapter's `Wi-Fi Direct` device/group-owner/client capabilities are also not proof of a successful advertisement. Run this packaged app on the target Windows installation to collect that evidence.

## Official references

- [Microsoft: WiFiDirectAdvertisementPublisher](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectadvertisementpublisher)
- [Microsoft: WiFiDirectAdvertisementPublisher.Start](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectadvertisementpublisher.start)
- [Microsoft: WiFiDirectAdvertisementPublisherStatus](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectadvertisementpublisherstatus)
- [Microsoft: WiFiDirectAdvertisementPublisherStatusChangedEventArgs](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectadvertisementpublisherstatuschangedeventargs)
- [Microsoft: WiFiDirectLegacySettings](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectlegacysettings)
- [Microsoft: WiFiDirectConnectionListener.ConnectionRequested](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectconnectionlistener.connectionrequested)
- [Microsoft: WiFiDirectDevice.FromIdAsync](https://learn.microsoft.com/en-us/uwp/api/windows.devices.wifidirect.wifidirectdevice.fromidasync)
- [Microsoft: App capability declarations](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/app-capability-declarations)
- [Microsoft: Windows-universal-samples Wi-Fi Direct C# manifest](https://github.com/microsoft/Windows-universal-samples/blob/main/Samples/WiFiDirect/cs/Package.appxmanifest)
- [Microsoft: Windows-universal-samples Wi-Fi Direct C# advertiser](https://github.com/microsoft/Windows-universal-samples/blob/main/Samples/WiFiDirect/cs/Scenario1_Advertiser.xaml.cs)
