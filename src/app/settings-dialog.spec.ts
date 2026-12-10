import { TestBed } from '@angular/core/testing';
import type { Theme } from '../../shared/api';
import { App } from './app';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { fakeApi, testPhoto } from './test-photos';

describe('SettingsDialog', () => {
  let saved: Theme;
  let calls: Theme[];

  beforeEach(async () => {
    saved = 'dark';
    calls = [];
    const api = fakeApi([testPhoto(1)], [], {
      getTheme: async () => saved,
      setTheme: async (theme) => {
        calls.push(theme);
        saved = theme;
      },
    });
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: PHOTO_TAGS_API, useValue: api }],
    }).compileComponents();
  });

  async function open() {
    const fixture = TestBed.createComponent(App);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button.settings')!.click();
    fixture.detectChanges();
    const dialog = () => el.querySelector('app-settings-dialog');
    const radios = () => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    await vi.waitFor(() => {
      fixture.detectChanges();
      if (!radios().some((r) => r.checked)) throw new Error('theme not loaded yet');
    });
    return { fixture, el, dialog, radios };
  }

  it('shows the saved theme and the three choices', async () => {
    const { radios } = await open();
    expect(radios().map((r) => r.parentElement!.textContent!.trim().split(' ')[0])).toEqual([
      'System',
      'Hell',
      'Dunkel',
    ]);
    expect(radios().find((r) => r.checked)!.value).toBe('dark');
  });

  it('saves a new choice right away', async () => {
    const { fixture, radios } = await open();
    radios()[1].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(calls).toEqual(['light']);
    expect(radios().find((r) => r.checked)!.value).toBe('light');
  });

  it('opens with Cmd+, and closes with Escape', async () => {
    const fixture = TestBed.createComponent(App);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', metaKey: true }));
    fixture.detectChanges();
    const dialog = el.querySelector('app-settings-dialog')!;
    expect(dialog).not.toBeNull();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('app-settings-dialog')).toBeNull();
  });
});
