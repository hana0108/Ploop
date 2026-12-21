import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { Subscription } from 'rxjs';
import { CommunicationService } from '../../services/communication.service';
import { CommunicationStatus, PloopDevice } from '../../models/ploop.models';

@Component({
  standalone: true,
  imports: [IonContent, IonIcon, CommonModule, RouterModule],
  templateUrl: './search.page.html',
  styleUrl: './search.page.scss',
})
export class SearchPage implements OnDestroy, OnInit {
  private readonly communication = inject(CommunicationService);
  private readonly router = inject(Router);
  private readonly changeDetector = inject(ChangeDetectorRef);
  devices: PloopDevice[] = [];
  scanning = false;
  connecting = false;
  status: CommunicationStatus | null = null;
  message = '';
  private hasEntered = false;
  private readonly subs: Subscription[] = [];

  ngOnInit(): void {
    this.subs.push(this.communication.devices$.subscribe(devices => this.devices = devices));
    this.subs.push(this.communication.errors$.subscribe(message => {
      if (message) this.message = message;
    }));
    this.subs.push(this.communication.connectedDevice$.subscribe(device => {
      if (!device || this.connecting) return;
      this.scanning = false;
      this.changeDetector.markForCheck();
      void this.router.navigate(['/chat', encodeURIComponent(device.id)]);
    }));
    void this.refresh();
  }

  async ionViewWillEnter() {
    if (this.hasEntered) await this.refresh();
    this.hasEntered = true;
  }

  ngOnDestroy(): void {
    this.subs.forEach(sub => sub.unsubscribe());
    if (this.scanning) void this.stopDiscovery();
  }

  async refresh(): Promise<void> {
    try {
      this.status = await this.communication.getStatus();
      this.message = this.status.error ?? '';
    } catch (error) {
      this.message = error instanceof Error ? error.message : String(error);
    } finally {
      this.changeDetector.markForCheck();
    }
  }

  async startDiscovery(): Promise<void> {
    if (!this.status?.available) return;
    this.scanning = true;
    this.message = '';
    try {
      await this.communication.startDiscovery();
    } catch (error) {
      this.scanning = false;
      this.message = error instanceof Error ? error.message : String(error);
    } finally {
      this.changeDetector.markForCheck();
    }
  }

  async stopDiscovery(): Promise<void> {
    try {
      await this.communication.stopDiscovery();
      this.scanning = false;
    } catch (error) {
      this.message = error instanceof Error ? error.message : String(error);
    }
    this.changeDetector.markForCheck();
  }

  async ionViewWillLeave(): Promise<void> {
    if (this.scanning) await this.stopDiscovery();
  }

  async connect(device: PloopDevice): Promise<void> {
    this.connecting = true;
    this.message = `Conectando con ${device.name}...`;
    this.changeDetector.markForCheck();
    try {
      await this.communication.authorizePeer(device.id);
      this.scanning = false;
      await this.communication.connect(device.id);
      await this.router.navigate(['/chat', encodeURIComponent(device.id)]);
    } catch (error) {
      this.connecting = false;
      this.message = error instanceof Error ? error.message : String(error);
      this.changeDetector.markForCheck();
    }
  }
}

