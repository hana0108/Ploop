import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { CommunicationStatus } from '../../models/ploop.models';
import { CommunicationService } from '../../services/communication.service';

@Component({
  standalone: true,
  imports: [IonContent, IonIcon, CommonModule, RouterModule],
  templateUrl: './connection.page.html',
  styleUrl: './connection.page.scss',
})
export class ConnectionPage implements OnInit {
  private readonly communication = inject(CommunicationService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  status: CommunicationStatus | null = null;

  ngOnInit(): void {
    void this.refresh();
  }

  async ionViewWillEnter(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.status = await this.communication.getStatus();
    this.changeDetector.markForCheck();
  }
}
