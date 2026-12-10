import { TestBed } from '@angular/core/testing';
import type { ResizeRequest } from '../../shared/api';
import { App } from './app';
import { PHOTO_TAGS_API } from './photo-tags-api';
import { fakeApi, testPhoto } from './test-photos';

describe('ResizeDialog', () => {
  let requests: ResizeRequest[];
  let scans: number;

  beforeEach(async () => {
    requests = [];
    scans = 0;
    const api = fakeApi([testPhoto(1), testPhoto(2), testPhoto(3)], [], {
      resizePhotos: async (request) => {
        requests.push(request);
        return {
          created: ['/fotos/1_1024.jpg', '/fotos/2_1024.jpg'],
          skipped: [{ fileName: '1.jpg', width: 2048, reason: 'too-small' }],
        };
      },
    });
    const scan = api.scanFolder;
    api.scanFolder = (root) => {
      scans++;
      return scan(root);
    };
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: PHOTO_TAGS_API, useValue: api }],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(App);
    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      if (el.querySelectorAll('.tile').length !== 3) throw new Error('no tiles yet');
    });
    await fixture.whenStable();
    const button = [...el.querySelectorAll<HTMLButtonElement>('.toolbar button')].find((b) =>
      b.textContent?.includes('Größe ändern'),
    )!;
    return { fixture, el, button };
  }

  it('is only available with a selection', async () => {
    const { fixture, el, button } = await render();
    expect(button.disabled).toBe(true);
    el.querySelector('.tile')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
  });

  it('resizes the selected photos to the checked widths and shows the result', async () => {
    const { fixture, el, button } = await render();
    const tiles = el.querySelectorAll('.tile');
    tiles[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    tiles[1].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    fixture.detectChanges();
    button.click();
    fixture.detectChanges();

    const dialog = el.querySelector('app-resize-dialog')!;
    expect(dialog.textContent).toContain('2 Fotos');
    const submit = dialog.querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(submit.disabled).toBe(true);

    const boxes = [...dialog.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    expect(boxes.map((b) => b.parentElement!.textContent!.trim())).toEqual([
      '2048',
      '1024',
      '768',
      '512',
      '256',
      '128',
      '64',
      '32',
    ]);
    boxes[0].click();
    boxes[1].click();
    fixture.detectChanges();
    const scansBefore = scans;
    submit.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      if (!dialog.textContent?.includes('erstellt')) throw new Error('not done');
    });
    expect(requests).toEqual([{ photoIds: [1, 2], widths: [2048, 1024] }]);
    expect(dialog.textContent).toContain('2 Dateien erstellt');
    expect(dialog.textContent).toContain('1.jpg (2048 px): Original ist schmaler');
    expect(scans).toBe(scansBefore + 1);

    [...dialog.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Schließen'))!
      .click();
    fixture.detectChanges();
    expect(el.querySelector('app-resize-dialog')).toBeNull();
  });
});
