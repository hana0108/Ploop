using System;
using System.Collections.ObjectModel;
using Windows.Devices.WiFiDirect;
using Windows.Security.Credentials;
using Windows.UI.Core;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;

namespace PloopWiFiDirectDiagnostic
{
    public sealed partial class MainPage : Page
    {
        private readonly ObservableCollection<string> _logEntries = new ObservableCollection<string>();
        private WiFiDirectAdvertisementPublisher _publisher;
        private WiFiDirectConnectionListener _connectionListener;
        private WiFiDirectConnectionRequest _pendingRequest;
        private WiFiDirectDevice _connectedDevice;

        public MainPage()
        {
            InitializeComponent();
            LogList.ItemsSource = _logEntries;
            AddLog("Aplicación UWP empaquetada. No hay un anuncio iniciado.");
        }

        private void StartButton_Click(object sender, RoutedEventArgs e)
        {
            if (_publisher != null)
            {
                AddLog("Ya existe una instancia del publisher en esta aplicación.");
                return;
            }

            var ssid = SsidBox.Text == null ? string.Empty : SsidBox.Text.Trim();
            var passphrase = PassphraseBox.Password;
            if (ssid.Length == 0 || System.Text.Encoding.UTF8.GetByteCount(ssid) > 32)
            {
                AddLog("Error de entrada: SSID requerido, con un máximo de 32 bytes UTF-8.");
                return;
            }

            if (passphrase.Length < 8 || passphrase.Length > 63)
            {
                AddLog("Error de entrada: la contraseña WPA2 debe tener de 8 a 63 caracteres.");
                return;
            }

            try
            {
                _publisher = new WiFiDirectAdvertisementPublisher();
                _publisher.StatusChanged += Publisher_StatusChanged;
                AddLog("Publisher creado. Estado inicial: " + _publisher.Status);

                _connectionListener = new WiFiDirectConnectionListener();
                _connectionListener.ConnectionRequested += ConnectionListener_ConnectionRequested;

                _publisher.Advertisement.IsAutonomousGroupOwnerEnabled = true;
                var legacySettings = _publisher.Advertisement.LegacySettings;
                legacySettings.IsEnabled = true;
                legacySettings.Ssid = ssid;

                var credential = new PasswordCredential();
                credential.Password = passphrase;
                legacySettings.Passphrase = credential;

                AddLog("Legacy configurado. IsAutonomousGroupOwnerEnabled=True; IsEnabled=True; SSID=" + ssid);
                AddLog("Contraseña configurada (no se escribe en el registro).");
                AddLog("Invocando WiFiDirectAdvertisementPublisher.Start().");
                _publisher.Start();
                AddLog("Estado inmediatamente después de Start(): " + _publisher.Status);

                PublisherStatusText.Text = "Estado: " + _publisher.Status;
                StartButton.IsEnabled = false;
                StopButton.IsEnabled = true;
            }
            catch (Exception ex)
            {
                AddException("No se pudo iniciar el anuncio", ex);
                PublisherStatusText.Text = "Estado: error al iniciar";
                ReleasePublisher();
            }
        }

        private async void Publisher_StatusChanged(
            WiFiDirectAdvertisementPublisher sender,
            WiFiDirectAdvertisementPublisherStatusChangedEventArgs args)
        {
            await Dispatcher.RunAsync(CoreDispatcherPriority.Normal, () =>
            {
                PublisherStatusText.Text = "Estado: " + args.Status;
                AddLog("StatusChanged: Status=" + args.Status +
                       "; Error=" + args.Error + " (" + (int)args.Error + ")");

                if (args.Status == WiFiDirectAdvertisementPublisherStatus.Aborted ||
                    args.Status == WiFiDirectAdvertisementPublisherStatus.Stopped)
                {
                    StartButton.IsEnabled = false;
                    StopButton.IsEnabled = true;
                }
            });
        }

        private async void ConnectionListener_ConnectionRequested(
            WiFiDirectConnectionListener sender,
            WiFiDirectConnectionRequestedEventArgs args)
        {
            try
            {
                var request = args.GetConnectionRequest();
                var deviceName = request.DeviceInformation.Name;
                await Dispatcher.RunAsync(CoreDispatcherPriority.Normal, () =>
                {
                    if (_pendingRequest != null)
                    {
                        _pendingRequest.Dispose();
                    }

                    _pendingRequest = request;
                    AcceptButton.IsEnabled = true;
                    ConnectionStatusText.Text = "Solicitud recibida de: " + deviceName;
                    AddLog("ConnectionRequested recibido de: " + deviceName);
                });
            }
            catch (Exception ex)
            {
                await Dispatcher.RunAsync(CoreDispatcherPriority.Normal, () =>
                    AddException("Error procesando ConnectionRequested", ex));
            }
        }

        private async void AcceptButton_Click(object sender, RoutedEventArgs e)
        {
            var request = _pendingRequest;
            if (request == null)
            {
                AddLog("No hay una solicitud pendiente para aceptar.");
                return;
            }

            _pendingRequest = null;
            AcceptButton.IsEnabled = false;

            try
            {
                AddLog("Aceptando solicitud de " + request.DeviceInformation.Name + " con WiFiDirectDevice.FromIdAsync().");
                var device = await WiFiDirectDevice.FromIdAsync(request.DeviceInformation.Id);
                if (device == null)
                {
                    AddLog("FromIdAsync no devolvió un dispositivo.");
                    ConnectionStatusText.Text = "Cliente: no se creó WiFiDirectDevice";
                    return;
                }

                if (_connectedDevice != null)
                {
                    _connectedDevice.ConnectionStatusChanged -= ConnectedDevice_ConnectionStatusChanged;
                    _connectedDevice.Dispose();
                }

                _connectedDevice = device;
                _connectedDevice.ConnectionStatusChanged += ConnectedDevice_ConnectionStatusChanged;
                ConnectionStatusText.Text = "Cliente: " + request.DeviceInformation.Name +
                                            " — " + _connectedDevice.ConnectionStatus;
                AddLog("WiFiDirectDevice creado. ConnectionStatus=" + _connectedDevice.ConnectionStatus);

                foreach (var endpoint in _connectedDevice.GetConnectionEndpointPairs())
                {
                    AddLog("Endpoint local=" + endpoint.LocalHostName.DisplayName +
                           "; remoto=" + endpoint.RemoteHostName.DisplayName);
                }
            }
            catch (Exception ex)
            {
                AddException("No se pudo aceptar/crear el dispositivo Wi-Fi Direct", ex);
                ConnectionStatusText.Text = "Cliente: error de conexión";
            }
            finally
            {
                request.Dispose();
            }
        }

        private async void ConnectedDevice_ConnectionStatusChanged(WiFiDirectDevice sender, object args)
        {
            await Dispatcher.RunAsync(CoreDispatcherPriority.Normal, () =>
            {
                ConnectionStatusText.Text = "Cliente: " + sender.ConnectionStatus;
                AddLog("ConnectionStatusChanged: " + sender.ConnectionStatus);
            });
        }

        private void StopButton_Click(object sender, RoutedEventArgs e)
        {
            ReleasePublisher();
        }

        private void ReleasePublisher()
        {
            if (_pendingRequest != null)
            {
                _pendingRequest.Dispose();
                _pendingRequest = null;
            }

            AcceptButton.IsEnabled = false;

            if (_connectedDevice != null)
            {
                _connectedDevice.ConnectionStatusChanged -= ConnectedDevice_ConnectionStatusChanged;
                _connectedDevice.Dispose();
                _connectedDevice = null;
                ConnectionStatusText.Text = "Cliente: desconectado";
            }

            if (_connectionListener != null)
            {
                _connectionListener.ConnectionRequested -= ConnectionListener_ConnectionRequested;
                _connectionListener = null;
            }

            if (_publisher != null)
            {
                var publisher = _publisher;
                try
                {
                    publisher.Stop();
                    AddLog("Stop() llamado. Estado final: " + publisher.Status);
                }
                catch (Exception ex)
                {
                    AddException("Error al detener el anuncio", ex);
                }
                finally
                {
                    publisher.StatusChanged -= Publisher_StatusChanged;
                    _publisher = null;
                }
            }

            PublisherStatusText.Text = "Estado: detenido";
            StartButton.IsEnabled = true;
            StopButton.IsEnabled = false;
        }

        private void AddLog(string message)
        {
            _logEntries.Add(DateTimeOffset.Now.ToString("HH:mm:ss.fff") + "  " + message);
            if (_logEntries.Count > 500)
            {
                _logEntries.RemoveAt(0);
            }

            if (_logEntries.Count > 0)
            {
                LogList.ScrollIntoView(_logEntries[_logEntries.Count - 1]);
            }
        }

        private void AddException(string operation, Exception ex)
        {
            AddLog(operation + ": HRESULT=0x" + unchecked((uint)ex.HResult).ToString("X8"));
            AddLog(ex.ToString());
        }
    }
}
