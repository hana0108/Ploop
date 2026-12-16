import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { CommunicationService, PLOOP_TRANSPORT } from './communication.service';

describe('CommunicationService without a native transport', () => {
  let communication: CommunicationService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        CommunicationService,
        { provide: PLOOP_TRANSPORT, useValue: null },
      ],
    });
    communication = TestBed.inject(CommunicationService);
  });

  it('reports the transport as unavailable and exposes no discovered peers', async () => {
    const status = await communication.getStatus();

    expect(status.available).toBe(false);
    expect(status.discovery).toBe('unavailable');
    expect(status.connected).toBe(false);
    expect(await firstValueFrom(communication.devices$)).toEqual([]);
  });

  it('rejects sending instead of presenting a local message as delivered', async () => {
    await expect(communication.sendMessage('test'))
      .rejects.toThrow('El transporte por Wi-Fi local todavía no está implementado.');
  });
});
