import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, EMPTY, of } from 'rxjs';
import { afterEach, vi } from 'vitest';
import { ChatPage } from './chat.page';
import { CommunicationService } from '../../services/communication.service';
import { StorageService } from '../../services/storage.service';

describe('ChatPage send control', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('submits the current input value through the native composer form', async () => {
    let confirmSend!: () => void;
    const connectedState = new BehaviorSubject(true);
    const connectedDeviceState = new BehaviorSubject({
      id: 'peer-id',
      name: 'Leo',
      state: 'connected' as const,
    });
    const communication = {
      connected$: connectedState.asObservable(),
      connectedDevice$: connectedDeviceState.asObservable(),
      receivedMessages$: EMPTY,
      errors$: of(null),
      connect: vi.fn().mockResolvedValue(undefined),
      sendMessage: vi.fn(() => new Promise<void>(resolve => { confirmSend = resolve; })),
    };
    const storage = {
      getMessages: vi.fn().mockReturnValue([]),
      getProfile: vi.fn().mockReturnValue({
        name: 'Ana',
        image: '',
        deviceId: 'local-id',
      }),
      saveMessage: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [ChatPage],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 'peer-id' } } },
        },
        { provide: CommunicationService, useValue: communication },
        { provide: StorageService, useValue: storage },
      ],
    });

    const fixture = TestBed.createComponent(ChatPage);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'Hola desde iPhone';
    const button = fixture.nativeElement.querySelector('.composer button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(1);
        return bytes;
      },
    });
    button.dispatchEvent(new Event('touchend', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(communication.sendMessage).toHaveBeenCalledWith('Hola desde iPhone');
    expect(fixture.componentInstance.draft).toBe('Hola desde iPhone');
    expect(fixture.componentInstance.sending).toBe(true);

    confirmSend();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.draft).toBe('');
    expect(input.value).toBe('');
    expect(storage.saveMessage).toHaveBeenCalledWith(expect.objectContaining({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
    }));
    fixture.destroy();
  });
});
