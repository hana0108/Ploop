import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { CommunicationStatus } from '../../models/ploop.models';
import { CommunicationService } from '../../services/communication.service';
import { StorageService } from '../../services/storage.service';
import { PloopProfile } from '../../models/ploop.models';
import { LocationService, LocationPermissionState } from '../../services/location/location.service';

@Component({
  standalone: true,
  imports: [IonContent, IonIcon, CommonModule, RouterModule],
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.scss',
})
export class SettingsPage implements OnInit {
  private readonly communication = inject(CommunicationService);
  private readonly storage = inject(StorageService);
  private readonly router = inject(Router);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly location = inject(LocationService);

  profile: PloopProfile | null = null;
  status: CommunicationStatus | null = null;

  locationPermission: LocationPermissionState | 'unknown' = 'unknown';
  locationPermissionLabel = 'Sin consultar';
  locationPermissionMessage = '';
  requestingLocation = false;

  ngOnInit(): void {
    this.profile = this.storage.getProfile();
    void this.refresh();
  }

  async ionViewWillEnter(): Promise<void> {
    this.profile = this.storage.getProfile();
    await this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      this.status = await this.communication.getStatus();
    } catch (error) {
      this.status = {
        platform: 'unknown',
        transport: null,
        available: false,
        discovery: 'unavailable',
        connected: false,
        deviceName: null,
        detail: 'No se pudo consultar la conexión local.',
        error: error instanceof Error ? error.message : String(error),
      };
    }
    await this.refreshLocationPermission();
    this.changeDetector.markForCheck();
  }

  async refreshLocationPermission(): Promise<void> {
    try {
      this.locationPermission = await this.location.checkPermissions();
      this.locationPermissionLabel = this.permissionLabel(this.locationPermission);
    } catch {
      this.locationPermission = 'unknown';
      this.locationPermissionLabel = 'No disponible';
    }
  }

  async requestLocationPermission(): Promise<void> {
    this.requestingLocation = true;
    this.locationPermissionMessage = '';
    this.changeDetector.markForCheck();
    try {
      let result = await this.location.requestPermissions();
      this.locationPermission = result;
      this.locationPermissionLabel = this.permissionLabel(result);

      // On web the browser prompt often appears only when requesting position.
      if (result !== 'granted' && result !== 'denied') {
        try {
          await this.location.getCurrentPosition();
          result = await this.location.checkPermissions();
          this.locationPermission = result;
          this.locationPermissionLabel = this.permissionLabel(result);
        } catch (err) {
          result = await this.location.checkPermissions().catch(() => result);
          this.locationPermission = result;
          this.locationPermissionLabel = this.permissionLabel(result);
          if (result !== 'granted') {
            const info = this.location.classifyError(err, this.locationPermission);
            this.locationPermissionMessage = this.location.userMessage(info);
            return;
          }
        }
      }

      if (result === 'granted') {
        this.locationPermissionMessage = 'Permiso de ubicación activado.';
      } else if (result === 'denied') {
        this.locationPermissionMessage = 'Permiso denegado. Si no aparece el cuadro de permiso, actívalo desde Ajustes del sistema > Aplicaciones > Ploop > Permisos > Ubicación.';
      } else {
        this.locationPermissionMessage = 'No se concedió el permiso de ubicación. Si el navegador no mostró el cuadro, revisa el ícono de candado del sitio y permite la ubicación.';
      }
    } catch (err) {
      const info = this.location.classifyError(err, this.locationPermission);
      this.locationPermissionMessage = this.location.userMessage(info);
      this.locationPermissionLabel = 'Error';
    } finally {
      this.requestingLocation = false;
      this.changeDetector.markForCheck();
    }
  }

  private permissionLabel(state: LocationPermissionState | 'unknown'): string {
    switch (state) {
      case 'granted':
        return 'Activada';
      case 'denied':
        return 'Denegada';
      case 'prompt':
        return 'Sin decidir';
      case 'prompt-with-rationale':
        return 'Requiere confirmación';
      default:
        return 'Sin consultar';
    }
  }

  editProfile() { void this.router.navigateByUrl('/profile'); }
}

