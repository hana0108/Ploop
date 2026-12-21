import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { CommunicationStatus, PloopConversation } from '../../models/ploop.models';
import { CommunicationService } from '../../services/communication.service';
import { StorageService } from '../../services/storage.service';
import { PloopProfile } from '../../models/ploop.models';

@Component({
  standalone: true,
  imports: [IonContent, IonIcon, CommonModule, RouterModule],
  templateUrl: './main.page.html',
  styleUrl: './main.page.scss',
})
export class MainPage implements OnInit {
  private readonly router = inject(Router);
  private readonly storage = inject(StorageService);
  private readonly communication = inject(CommunicationService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  profile: PloopProfile | null = null;
  status: CommunicationStatus | null = null;
  conversations: PloopConversation[] = [];
  ngOnInit(): void {
    this.profile = this.storage.getProfile();
    if (!this.profile) {
      void this.router.navigateByUrl('/profile');
      return;
    }
    void this.refreshSnapshot();
  }

  async ionViewWillEnter(): Promise<void> {
    await this.refreshSnapshot();
  }

  private async refreshSnapshot(): Promise<void> {
    this.profile = this.storage.getProfile();
    this.conversations = this.storage.getConversations();
    this.status = await this.communication.getStatus();
    this.changeDetector.markForCheck();
  }

  get connectionLabel(): string {
    return this.status?.detail ?? 'Consultando la conexión local';
  }

  formatTime(timestamp: number): string {
    return new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' }).format(timestamp);
  }

  openSearch(): void { void this.router.navigateByUrl('/search'); }
  openConnection(): void { void this.router.navigateByUrl('/connection'); }
  openChat(conversationId: string): void {
    void this.router.navigate(['/chat', encodeURIComponent(conversationId)]);
  }
}

