import pathlib
p = pathlib.Path('src/app/pages/search/search.page.html')
p.write_text("""<ion-content [fullscreen="true">
  <header class="page-header">
    <button class="icon-button" routerLink="/main" aria-label="Volver">
      <ion-icon name="arrow-back-outline"></ion-icon>
    </button>
    <h1>Dispositivos cercanos</h1>
    <span></span>
  </header>

  <main class="screen-shell">
    <p class="screen-intro">Ploop mostrará aquí únicamente dispositivos descubiertos por una conexión local compatible.</p>

    <section class="search-panel">
      <div class="radar" [class.scanning]="scanning">
        <ion-icon name="wifi-outline" aria-hidden="true"></ion-icon>
      </div>
      <h2>{{ scanning ? 'Buscando en la red local' : status?.available ? 'Descubrimiento disponible' : 'Descubrimiento no disponible' }}</h2>
      <p>{{ message || status?.detail || 'Consultando el transporte local.' }}</p>
      @if (status?.available) {
        <button
          class="button-secondary"
          type="button"
          (click)="scanning ? stopDiscovery() : startDiscovery()"
          [disabled]="connecting"
        >
          {{ scanning ? 'Detener búsqueda' : 'Buscar dispositivos' }}
        </button>
      }
    </section>

    <section class="device-list">
      <div class="section-heading">
        <h2>Encontrados</h2>
        <span>{{ devices.length }}</span>
      </div>

      @for (device of devices; track device.id) {
        <button
          class="device-row"
          type="button"
          [disabled]="connecting"
          (click)="connect(device)"
        >
          <span class="device-avatar"><ion-icon name="phone-portrait-outline" aria-hidden="true"></ion-icon></span>
          <span class="device-copy">
            <strong>{{ device.name || 'Dispositivo Ploop' }}</strong>
            <small>{{ device.state === 'connected' ? 'Conectado' : 'Descubierto en la red local' }}</small>
          </span>
          <ion-icon name="chevron-forward-outline" aria-hidden="true"></ion-icon>
        </button>
      }

      @if (devices.length === 0) {
        <p class="empty-search">
          {{ scanning ? 'Esperando dispositivos reales.' : status?.available ? 'No se han detectado dispositivos.' : 'No hay un transporte activo; no se muestran dispositivos.' }}
        </p>
      }
    </section>
  </main>
</ion-content>
""", encoding='utf-8', newline='\n')
print('ok')
