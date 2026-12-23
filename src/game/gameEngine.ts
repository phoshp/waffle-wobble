import * as THREE from 'three';
import { SoundEngine } from '../audio/soundEngine';
import { generateCustomer, SPECIES_DATA } from '../data/animals';
import {
  BATTER_LIST,
  BATTERS,
  createDefaultSave,
  DECOR_LIST,
  SAVE_STORAGE_KEY,
  SYRUP_LIST,
  SYRUPS,
  TOPPING_LIST,
  TOPPINGS,
  UPGRADE_LIST,
} from '../data/catalog';
import type {
  ActiveTool,
  BatterId,
  CustomerProfile,
  DaySummary,
  GamePhase,
  SaveData,
  ServedWaffleReport,
} from '../types';
import { AnimalCustomer } from './animalBuilder';
import { ToppingPhysicsSystem } from './physicsToppings';
import { UnderCounterPigeon } from './pigeonBin';
import { CafeScene, PLATE_HOME } from './scene';
import { evaluateServedWaffle } from './scoring';
import { SyrupSystem } from './syrupSystem';
import { WaffleIronSystem } from './waffleIron';

const DAY_DURATION_SECONDS = 150; // Cozy ~2.5 min shift

export class WaffleWobbleEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly cafe: CafeScene;
  private readonly iron: WaffleIronSystem;
  private readonly syrup: SyrupSystem;
  private readonly toppings: ToppingPhysicsSystem;
  private readonly customer: AnimalCustomer;
  private readonly pigeon: UnderCounterPigeon;
  private readonly sound: SoundEngine;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.18);
  private readonly planeHit = new THREE.Vector3();

  private save: SaveData;
  private phase: GamePhase = 'title';
  private previousPhaseBeforePause: GamePhase = 'playing';
  private dayElapsed = 0;
  private ordersThisDay = 0;
  private closingTriggered = false;
  private currentCustomer: CustomerProfile | null = null;
  private customerWaitTime = 0;
  private activeTool: ActiveTool = { kind: 'none' };
  private shopTab: 'ingredients' | 'kitchen' | 'decor' = 'ingredients';

  private daySummary: DaySummary = this.emptySummary(1);
  private rafId = 0;
  private lastFrameTime = 0;
  private totalTime = 0;
  private toastTimeout: number | null = null;
  private reactionTimeout: number | null = null;

  // Pointer interaction state
  private pointerDown = false;
  private pointerMode: 'none' | 'pour' | 'syrup' | 'flick' = 'none';
  private pointerStartX = 0;
  private pointerStartY = 0;
  private lastPointerId = -1;

  // Cached DOM references
  private readonly el: {
    hudTop: HTMLElement;
    hudDayLabel: HTMLElement;
    hudClockIcon: HTMLElement;
    hudClockFill: HTMLElement;
    hudLastOrder: HTMLElement;
    hudCoinsVal: HTMLElement;
    btnSettings: HTMLButtonElement;
    orderBubble: HTMLElement;
    orderName: HTMLElement;
    orderSpeciesBadge: HTMLElement;
    patienceFill: HTMLElement;
    orderQuote: HTMLElement;
    orderIcons: HTMLElement;
    comedyToast: HTMLElement;
    reactionBanner: HTMLElement;
    reactionStars: HTMLElement;
    reactionText: HTMLElement;
    reactionTags: HTMLElement;
    reactionPayout: HTMLElement;
    hintPill: HTMLElement;
    ironGauge: HTMLElement;
    ironGaugeLabel: HTMLElement;
    ironGaugeSweet: HTMLElement;
    ironGaugeFill: HTMLElement;
    hudBottom: HTMLElement;
    btnPigeon: HTMLButtonElement;
    btnIronAction: HTMLButtonElement;
    btnServe: HTMLButtonElement;
    batterStrip: HTMLElement;
    ingredientTrayWrap: HTMLElement;
    trayStatusLabel: HTMLElement;
    btnClearTool: HTMLButtonElement;
    ingredientTray: HTMLElement;
    screenTitle: HTMLElement;
    btnPlay: HTMLButtonElement;
    btnOpenShopTitle: HTMLButtonElement;
    titleSaveInfo: HTMLElement;
    btnTitleMute: HTMLButtonElement;
    screenReceipt: HTMLElement;
    receiptTitle: HTMLElement;
    receiptSubtitle: HTMLElement;
    recServed: HTMLElement;
    recSales: HTMLElement;
    recTips: HTMLElement;
    recBonks: HTMLElement;
    recDisasters: HTMLElement;
    recStars: HTMLElement;
    recTotalCoins: HTMLElement;
    receiptReviewList: HTMLElement;
    btnToShop: HTMLButtonElement;
    btnSkipToNextDay: HTMLButtonElement;
    screenShop: HTMLElement;
    shopCoinsVal: HTMLElement;
    shopItems: HTMLElement;
    btnShopNextDay: HTMLButtonElement;
    screenSettings: HTMLElement;
    btnToggleSfx: HTMLButtonElement;
    btnToggleBgm: HTMLButtonElement;
    btnToggleHints: HTMLButtonElement;
    btnResume: HTMLButtonElement;
    btnEndDayEarly: HTMLButtonElement;
    btnResetSave: HTMLButtonElement;
  };

  constructor(canvas: HTMLCanvasElement, shell: HTMLElement) {
    this.canvas = canvas;
    this.save = this.loadSave();

    this.sound = new SoundEngine();
    this.cafe = new CafeScene(canvas, shell);
    this.iron = new WaffleIronSystem(this.cafe.scene);
    this.syrup = new SyrupSystem(this.cafe.scene);
    this.toppings = new ToppingPhysicsSystem(this.cafe.scene);
    this.customer = new AnimalCustomer(this.cafe.scene);
    this.pigeon = new UnderCounterPigeon(this.cafe.scene);

    this.el = this.bindElements();
    this.wireSystemCallbacks();
    this.wireUiEvents();
    this.wireCanvasPointerEvents();
    this.applySaveToWorld();
    this.refreshTitleScreen();

    // Show a friendly preview customer idling in the sunlit café on the title screen!
    const previewCustomer = generateCustomer(1, 0, ['vanilla'], ['maple'], ['butter', 'strawberry']);
    this.customer.spawn(previewCustomer);
    this.cafe.setCameraMode('overview');
    this.cafe.updateDayProgress(0.18);

    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private q<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`Missing DOM element #${id}`);
    return node as T;
  }

  private bindElements() {
    return {
      hudTop: this.q('hud-top'),
      hudDayLabel: this.q('hud-day-label'),
      hudClockIcon: this.q('hud-clock-icon'),
      hudClockFill: this.q('hud-clock-fill'),
      hudLastOrder: this.q('hud-last-order'),
      hudCoinsVal: this.q('hud-coins-val'),
      btnSettings: this.q<HTMLButtonElement>('btn-settings'),
      orderBubble: this.q('order-bubble'),
      orderName: this.q('order-name'),
      orderSpeciesBadge: this.q('order-species-badge'),
      patienceFill: this.q('patience-fill'),
      orderQuote: this.q('order-quote'),
      orderIcons: this.q('order-icons'),
      comedyToast: this.q('comedy-toast'),
      reactionBanner: this.q('reaction-banner'),
      reactionStars: this.q('reaction-stars'),
      reactionText: this.q('reaction-text'),
      reactionTags: this.q('reaction-tags'),
      reactionPayout: this.q('reaction-payout'),
      hintPill: this.q('hint-pill'),
      ironGauge: this.q('iron-gauge'),
      ironGaugeLabel: this.q('iron-gauge-label'),
      ironGaugeSweet: this.q('iron-gauge-sweet'),
      ironGaugeFill: this.q('iron-gauge-fill'),
      hudBottom: this.q('hud-bottom'),
      btnPigeon: this.q<HTMLButtonElement>('btn-pigeon'),
      btnIronAction: this.q<HTMLButtonElement>('btn-iron-action'),
      btnServe: this.q<HTMLButtonElement>('btn-serve'),
      batterStrip: this.q('batter-strip'),
      ingredientTrayWrap: this.q('ingredient-tray-wrap'),
      trayStatusLabel: this.q('tray-status-label'),
      btnClearTool: this.q<HTMLButtonElement>('btn-clear-tool'),
      ingredientTray: this.q('ingredient-tray'),
      screenTitle: this.q('screen-title'),
      btnPlay: this.q<HTMLButtonElement>('btn-play'),
      btnOpenShopTitle: this.q<HTMLButtonElement>('btn-open-shop-title'),
      titleSaveInfo: this.q('title-save-info'),
      btnTitleMute: this.q<HTMLButtonElement>('btn-title-mute'),
      screenReceipt: this.q('screen-receipt'),
      receiptTitle: this.q('receipt-title'),
      receiptSubtitle: this.q('receipt-subtitle'),
      recServed: this.q('rec-served'),
      recSales: this.q('rec-sales'),
      recTips: this.q('rec-tips'),
      recBonks: this.q('rec-bonks'),
      recDisasters: this.q('rec-disasters'),
      recStars: this.q('rec-stars'),
      recTotalCoins: this.q('rec-total-coins'),
      receiptReviewList: this.q('receipt-review-list'),
      btnToShop: this.q<HTMLButtonElement>('btn-to-shop'),
      btnSkipToNextDay: this.q<HTMLButtonElement>('btn-skip-to-next-day'),
      screenShop: this.q('screen-shop'),
      shopCoinsVal: this.q('shop-coins-val'),
      shopItems: this.q('shop-items'),
      btnShopNextDay: this.q<HTMLButtonElement>('btn-shop-next-day'),
      screenSettings: this.q('screen-settings'),
      btnToggleSfx: this.q<HTMLButtonElement>('btn-toggle-sfx'),
      btnToggleBgm: this.q<HTMLButtonElement>('btn-toggle-bgm'),
      btnToggleHints: this.q<HTMLButtonElement>('btn-toggle-hints'),
      btnResume: this.q<HTMLButtonElement>('btn-resume'),
      btnEndDayEarly: this.q<HTMLButtonElement>('btn-end-day-early'),
      btnResetSave: this.q<HTMLButtonElement>('btn-reset-save'),
    };
  }

  private wireSystemCallbacks(): void {
    this.iron.onBurnWarning = () => {
      if (this.save.upgrades.includes('burn_ding')) {
        this.sound.play('burn_warning', 0.9);
        this.showToast('DING! Almost crispy!');
      }
    };

    this.iron.onBurnt = () => {
      this.sound.play('burn_warning', 1.0);
      this.cafe.triggerShake(0.055, 0.28);
      this.showToast('SMOKE ALARM! Burnt!');
    };

    this.iron.onWaffleLanded = (info) => {
      this.sound.play('waffle_pop', 0.85);
      this.toppings.setWaffleCollider(true, info.radius, info.thickness, info.topY);
      this.cafe.setCameraMode('plate');
      this.syncKitchenUI();
      if (info.pourQuality === 'tiny') this.showToast('Shrinkflation Waffle!');
      else if (info.pourQuality === 'mega') this.showToast('MEGA LUMPY!');
      else if (info.doneness === 'burnt') this.showToast('Hockey Puck!');
    };

    this.syrup.onSquirtTick = () => {
      this.sound.playSquirtTick();
    };

    this.toppings.onToppingWhoosh = () => {
      this.sound.play('topping_whoosh', 0.75);
    };

    this.toppings.onToppingBounce = () => {
      this.sound.play('topping_boing', 0.65);
      this.syncOrderChips();
    };

    this.toppings.onToppingSplat = () => {
      this.sound.play('topping_splat', 0.65);
    };

    this.toppings.onFaceBonk = (_id, mesh, hitWorld) => {
      this.sound.play('face_bonk', 1.0);
      this.sound.play('voice_shocked', 0.8);
      this.cafe.triggerShake(0.08, 0.25);
      this.customer.attachBonkedTopping(mesh, hitWorld);
      this.showToast('BONK!!');
    };
  }

  private wireUiEvents(): void {
    this.el.btnPlay.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('ui_pop');
      this.startDay();
    });

    this.el.btnOpenShopTitle.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('ui_pop');
      this.openShop();
    });

    this.el.btnTitleMute.addEventListener('click', () => {
      this.sound.unlock();
      const next = !(this.save.sfxEnabled || this.save.bgmEnabled);
      this.save.sfxEnabled = next;
      this.save.bgmEnabled = next;
      this.persistSave();
      this.applySaveToWorld();
      this.refreshTitleScreen();
    });

    this.el.btnSettings.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('ui_pop');
      this.openSettings();
    });

    this.el.btnResume.addEventListener('click', () => {
      this.sound.play('ui_pop');
      this.closeSettings();
    });

    this.el.btnEndDayEarly.addEventListener('click', () => {
      this.sound.play('ui_pop');
      this.closeSettings();
      this.finishDay();
    });

    this.el.btnResetSave.addEventListener('click', () => {
      this.save = createDefaultSave();
      this.persistSave();
      this.applySaveToWorld();
      this.closeSettings();
      this.clearCounter();
      this.phase = 'title';
      this.hideAllModals();
      this.el.hudTop.classList.add('hidden');
      this.el.hudBottom.classList.add('hidden');
      this.el.orderBubble.classList.add('hidden');
      this.el.ironGauge.classList.add('hidden');
      this.el.hintPill.classList.add('hidden');
      this.el.screenTitle.classList.remove('hidden');
      this.refreshTitleScreen();
      this.cafe.setCameraMode('overview');
      const preview = generateCustomer(1, 0, ['vanilla'], ['maple'], ['butter', 'strawberry']);
      this.customer.spawn(preview);
    });

    this.el.btnToggleSfx.addEventListener('click', () => {
      this.sound.unlock();
      this.save.sfxEnabled = !this.save.sfxEnabled;
      this.persistSave();
      this.applySaveToWorld();
      this.syncSettingsButtons();
      this.sound.play('ui_pop');
    });

    this.el.btnToggleBgm.addEventListener('click', () => {
      this.sound.unlock();
      this.save.bgmEnabled = !this.save.bgmEnabled;
      this.persistSave();
      this.applySaveToWorld();
      this.syncSettingsButtons();
      this.sound.play('ui_pop');
    });

    this.el.btnToggleHints.addEventListener('click', () => {
      this.sound.unlock();
      this.save.hintsEnabled = !this.save.hintsEnabled;
      this.persistSave();
      this.syncSettingsButtons();
      this.sound.play('ui_pop');
    });

    // Iron contextual thumb button (supports hold-to-pour AND tap-to-close/open)
    this.el.btnIronAction.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.sound.unlock();
      if (this.phase !== 'playing') return;
      if (this.iron.state === 'empty') {
        this.iron.beginPour();
        this.cafe.setCameraMode('iron');
        this.syncKitchenUI();
      } else if (this.iron.state === 'ready_to_close') {
        if (this.iron.closeAndCook()) {
          this.sound.play('iron_close', 0.9);
          this.cafe.setCameraMode('iron');
          this.syncKitchenUI();
        }
      } else if (this.iron.state === 'cooking') {
        const w = this.iron.popOpen();
        if (w) {
          this.sound.play('iron_open', 0.85);
          this.syncKitchenUI();
        }
      }
    });

    const releasePourBtn = () => {
      if (this.iron.state === 'pouring') {
        this.iron.endPour();
        this.syncKitchenUI();
      }
    };
    this.el.btnIronAction.addEventListener('pointerup', releasePourBtn);
    this.el.btnIronAction.addEventListener('pointerleave', releasePourBtn);
    this.el.btnIronAction.addEventListener('pointercancel', releasePourBtn);

    // Pigeon scraps button
    this.el.btnPigeon.addEventListener('click', () => {
      this.sound.unlock();
      if (this.phase !== 'playing') return;
      this.triggerPigeonScrap();
    });

    // Serve button
    this.el.btnServe.addEventListener('click', () => {
      this.sound.unlock();
      if (this.phase !== 'playing') return;
      this.serveCurrentWaffle();
    });

    this.el.btnClearTool.addEventListener('click', () => {
      this.sound.play('ui_pop');
      this.selectTool({ kind: 'none' });
    });

    // Receipt & Shop buttons
    this.el.btnToShop.addEventListener('click', () => {
      this.sound.play('ui_pop');
      this.openShop();
    });

    this.el.btnSkipToNextDay.addEventListener('click', () => {
      this.sound.play('ui_pop');
      this.startDay();
    });

    this.el.btnShopNextDay.addEventListener('click', () => {
      this.sound.play('ui_pop');
      this.startDay();
    });

    // Shop category tabs
    document.querySelectorAll<HTMLButtonElement>('.shop-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.play('ui_pop');
        const tab = btn.dataset.tab as 'ingredients' | 'kitchen' | 'decor';
        this.shopTab = tab;
        document.querySelectorAll('.shop-tab').forEach((t) => {
          const active = t === btn;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        this.renderShopItems();
      });
    });
  }

  private wireCanvasPointerEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.unlock();
      if (this.phase !== 'playing') return;
      this.lastPointerId = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      this.pointerDown = true;
      this.pointerStartX = e.clientX;
      this.pointerStartY = e.clientY;
      this.pointerMode = 'none';

      // Direct 3D raycast hits against Bell, Pigeon, or Iron (using canvas bounding rect!)
      const hitRole = this.raycastInteractiveRole(e.clientX, e.clientY);

      if (hitRole === 'bell' && this.iron.cookedWaffle) {
        this.serveCurrentWaffle();
        return;
      }

      if (hitRole === 'pigeon' && (this.iron.cookedWaffle || this.iron.state !== 'empty')) {
        this.triggerPigeonScrap();
        return;
      }

      if (hitRole === 'iron') {
        if (this.iron.state === 'empty') {
          this.pointerMode = 'pour';
          this.iron.beginPour();
          this.cafe.setCameraMode('iron');
          this.syncKitchenUI();
          return;
        }
        if (this.iron.state === 'ready_to_close') {
          if (this.iron.closeAndCook()) {
            this.sound.play('iron_close', 0.9);
            this.syncKitchenUI();
          }
          return;
        }
        if (this.iron.state === 'cooking') {
          const w = this.iron.popOpen();
          if (w) {
            this.sound.play('iron_open', 0.85);
            this.syncKitchenUI();
          }
          return;
        }
      }

      // Syrup drizzle dragging
      if (this.activeTool.kind === 'syrup' && this.iron.cookedWaffle) {
        this.pointerMode = 'syrup';
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, this.iron.cookedWaffle.topY);
        if (pt) {
          this.syrup.beginSquirt(pt, this.iron.cookedWaffle.topY, this.iron.cookedWaffle.radius);
          this.syncOrderChips();
        }
        return;
      }

      // Topping flick aiming
      if (this.activeTool.kind === 'topping' && this.iron.cookedWaffle) {
        this.pointerMode = 'flick';
        this.toppings.beginAim();
        return;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.pointerDown || e.pointerId !== this.lastPointerId || this.phase !== 'playing') {
        return;
      }
      if (this.pointerMode === 'syrup' && this.iron.cookedWaffle) {
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, this.iron.cookedWaffle.topY);
        if (pt) {
          this.syrup.moveSquirt(pt, this.iron.cookedWaffle.topY, this.iron.cookedWaffle.radius);
          this.syncOrderChips();
        }
      } else if (this.pointerMode === 'flick') {
        this.toppings.updateAim(e.clientX - this.pointerStartX, e.clientY - this.pointerStartY);
      }
    });

    const endPointer = (e: PointerEvent) => {
      if (!this.pointerDown || e.pointerId !== this.lastPointerId) return;
      this.pointerDown = false;
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }

      if (this.pointerMode === 'pour') {
        this.iron.endPour();
        this.syncKitchenUI();
      } else if (this.pointerMode === 'syrup') {
        this.syrup.endSquirt();
        this.syncOrderChips();
      } else if (this.pointerMode === 'flick') {
        const dy = e.clientY - this.pointerStartY;
        if (dy < -12) {
          this.toppings.releaseThrow();
        } else {
          this.toppings.cancelAim();
        }
      }
      this.pointerMode = 'none';
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);
  }

  private setPointerNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastInteractiveRole(clientX: number, clientY: number): string | null {
    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.cafe.camera);
    const targets: THREE.Object3D[] = [
      this.cafe.bellHitMesh,
      this.pigeon.hitMesh,
      this.iron.hitMesh,
    ];
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    return (hits[0].object.userData.role as string) || null;
  }

  private raycastCounterPlane(clientX: number, clientY: number, yLevel: number): THREE.Vector3 | null {
    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.cafe.camera);
    this.dragPlane.constant = -yLevel;
    const hit = this.raycaster.ray.intersectPlane(this.dragPlane, this.planeHit);
    return hit ? this.planeHit : null;
  }

  private loadSave(): SaveData {
    try {
      const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return createDefaultSave();
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      return { ...createDefaultSave(), ...parsed };
    } catch {
      return createDefaultSave();
    }
  }

  private persistSave(): void {
    try {
      window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(this.save));
    } catch {
      // Ignore quota errors in private mode
    }
  }

  private applySaveToWorld(): void {
    this.cafe.setDecorOwned(this.save.decor);
    this.iron.setUpgrades(
      this.save.upgrades.includes('fast_iron'),
      this.save.upgrades.includes('burn_ding'),
    );
    this.syrup.setMegaNozzle(this.save.upgrades.includes('mega_syrup'));
    this.toppings.setStickyPlate(this.save.upgrades.includes('sticky_plate'));
    this.sound.setSettings(
      this.save.sfxEnabled,
      this.save.bgmEnabled,
      this.save.decor.includes('lofi_radio'),
    );
    this.el.hudCoinsVal.textContent = String(this.save.coins);
    this.el.shopCoinsVal.textContent = String(this.save.coins);
  }

  private refreshTitleScreen(): void {
    this.el.btnPlay.textContent =
      this.save.day === 1 && this.save.totalServed === 0
        ? 'Open Café'
        : `Open Day ${this.save.day}`;
    this.el.btnOpenShopTitle.classList.toggle('hidden', this.save.coins < 25 && this.save.day <= 1);
    this.el.titleSaveInfo.textContent = `Day ${this.save.day} • ${this.save.coins} coins`;
    const soundOn = this.save.sfxEnabled || this.save.bgmEnabled;
    this.el.btnTitleMute.textContent = soundOn ? '🔊 Sound On' : '🔇 Muted';
  }

  private hideAllModals(): void {
    this.el.screenTitle.classList.add('hidden');
    this.el.screenReceipt.classList.add('hidden');
    this.el.screenShop.classList.add('hidden');
    this.el.screenSettings.classList.add('hidden');
  }

  private emptySummary(day: number): DaySummary {
    return {
      day,
      servedCount: 0,
      salesCoins: 0,
      tipCoins: 0,
      faceBonks: 0,
      disasters: 0,
      starSum: 0,
      reviews: [],
    };
  }

  private startDay(): void {
    this.hideAllModals();
    this.el.hudTop.classList.remove('hidden');
    this.el.hudBottom.classList.remove('hidden');
    this.el.reactionBanner.classList.add('hidden');
    this.el.hudLastOrder.classList.add('hidden');

    this.phase = 'playing';
    this.dayElapsed = 0;
    this.ordersThisDay = 0;
    this.closingTriggered = false;
    this.daySummary = this.emptySummary(this.save.day);
    this.el.hudDayLabel.textContent = `Day ${this.save.day}`;
    this.el.hudClockFill.style.width = '0%';
    this.el.hudClockIcon.textContent = '☀️';
    this.cafe.updateDayProgress(0);

    this.renderBatterStrip();
    this.renderIngredientTray();
    this.applySaveToWorld();
    this.spawnNextCustomer();
  }

  private spawnNextCustomer(): void {
    this.clearCounter();
    this.selectTool({ kind: 'none' });

    const profile = generateCustomer(
      this.save.day,
      this.ordersThisDay,
      this.save.unlockedBatters,
      this.save.unlockedSyrups,
      this.save.unlockedToppings,
    );
    this.currentCustomer = profile;
    this.customerWaitTime = 0;
    this.customer.spawn(profile);

    // Default batter matches unlocked selection cleanly
    this.iron.setBatter(this.iron.selectedBatter);

    this.el.orderName.textContent = profile.name;
    this.el.orderSpeciesBadge.textContent = SPECIES_DATA[profile.species].label;
    this.el.orderQuote.textContent = `"${profile.quote}"`;
    this.el.patienceFill.style.width = '100%';
    this.el.patienceFill.style.background = '#6D8768';
    this.el.orderBubble.classList.remove('hidden');
    this.el.reactionBanner.classList.add('hidden');

    this.syncOrderChips();
    this.syncKitchenUI();
    this.cafe.setCameraMode('overview');
  }

  private clearCounter(): void {
    if (this.reactionTimeout !== null) {
      window.clearTimeout(this.reactionTimeout);
      this.reactionTimeout = null;
    }
    this.iron.clearCookedWaffle();
    this.iron.resetIron();
    this.syrup.clearAll();
    this.toppings.clearAll();
    this.toppings.setWaffleCollider(false, 0.34, 0.12, 0.2);
    this.cafe.resetPlate();
  }

  private triggerPigeonScrap(): void {
    this.sound.play('pigeon_coo', 0.9);
    this.showToast('Pigeon Snack Time!');
    this.selectTool({ kind: 'none' });
    this.pigeon.gobbleTrash(() => {
      this.iron.clearCookedWaffle();
      this.iron.resetIron();
      this.syrup.clearAll();
      this.toppings.clearAll();
      this.toppings.setWaffleCollider(false, 0.34, 0.12, 0.2);
      this.cafe.resetPlate();
      this.cafe.setCameraMode('iron');
      this.syncKitchenUI();
      this.syncOrderChips();
    });
  }

  private serveCurrentWaffle(): void {
    const waffle = this.iron.cookedWaffle;
    const cust = this.currentCustomer;
    if (!waffle || !cust) return;

    this.selectTool({ kind: 'none' });
    this.sound.play('bell_ding', 0.95);
    this.cafe.triggerBellPress();
    this.phase = 'reacting';
    this.el.orderBubble.classList.add('hidden');
    this.el.hudBottom.classList.add('hidden');
    this.el.hintPill.classList.add('hidden');
    this.el.ironGauge.classList.add('hidden');

    // Slide plate gently toward customer window
    this.cafe.setPlateSlide(-0.18, 0, -0.35);
    waffle.mesh.position.x = PLATE_HOME.x - 0.18;
    waffle.mesh.position.z = PLATE_HOME.z - 0.35;
    this.syrup.shiftWaffleDrops(-0.18, -0.35);
    this.toppings.shiftWaffleToppings(-0.18, -0.35);

    const tStats = this.toppings.getStats();
    const patienceRatio = THREE.MathUtils.clamp(
      1 - this.customerWaitTime / cust.patienceSeconds,
      0,
      1,
    );

    const report: ServedWaffleReport = {
      batter: waffle.batter,
      pourQuality: waffle.pourQuality,
      doneness: waffle.doneness,
      syrupDropsOnWaffle: { ...this.syrup.dropsOnWaffle },
      syrupDropsMissed: this.syrup.dropsMissed,
      toppingsOnWaffle: tStats.toppingsOnWaffle,
      toppingsMissed: tStats.toppingsMissed,
      maxStackHeight: tStats.maxStackHeight,
      faceBonks: this.toppings.faceBonks,
      patienceRatio,
    };

    const reaction = evaluateServedWaffle(
      cust,
      report,
      this.save.upgrades,
      this.save.decor.includes('lucky_cat'),
    );

    // Update totals & persistence
    const earned = reaction.baseCoins + reaction.tipCoins;
    this.save.coins += earned;
    this.save.totalServed += 1;
    if (!this.save.completedFirstOrder) {
      this.save.completedFirstOrder = true;
    }
    this.persistSave();
    this.el.hudCoinsVal.textContent = String(this.save.coins);

    this.daySummary.servedCount += 1;
    this.daySummary.salesCoins += reaction.baseCoins;
    this.daySummary.tipCoins += reaction.tipCoins;
    this.daySummary.faceBonks += report.faceBonks;
    if (reaction.isDisaster) this.daySummary.disasters += 1;
    this.daySummary.starSum += reaction.stars;
    this.daySummary.reviews.push(reaction.review);

    // Trigger customer camera, animation & sounds
    this.cafe.setCameraMode('reaction');
    this.customer.triggerReaction(reaction.reactionAnim);

    if (reaction.reactionAnim === 'reactCatBat') {
      this.sound.play('voice_grumpy', 0.9);
      this.sound.play('plate_smash', 0.95);
      this.cafe.triggerShake(0.11, 0.35);
      this.toppings.flingPlateOffCounter(this.cafe.plateGroup, waffle.mesh);
    } else if (reaction.reactionAnim === 'reactHappy' || reaction.reactionAnim === 'reactPigeonFeast') {
      this.sound.play(reaction.reactionAnim === 'reactPigeonFeast' ? 'pigeon_coo' : 'voice_happy', 0.85);
      this.sound.play('cash_register', 0.78);
    } else if (reaction.reactionAnim === 'reactZen') {
      this.sound.play('voice_zen', 0.85);
      this.sound.play('cash_register', 0.65);
    } else {
      this.sound.play('voice_grumpy', 0.85);
    }

    // Show reaction banner
    this.el.reactionStars.textContent = '★'.repeat(reaction.stars) + '☆'.repeat(5 - reaction.stars);
    this.el.reactionText.textContent = `"${reaction.reactionLine}"`;
    this.el.reactionTags.innerHTML = reaction.comedyTags
      .map((t) => `<span class="comedy-tag${t.good ? ' good' : ''}">${t.label}</span>`)
      .join('');
    this.el.reactionPayout.textContent = `+${earned} coins${reaction.tipCoins > 0 ? ` (incl. ${reaction.tipCoins} tip)` : ''}`;
    this.el.reactionBanner.classList.remove('hidden');

    this.ordersThisDay += 1;

    this.reactionTimeout = window.setTimeout(() => {
      this.el.reactionBanner.classList.add('hidden');
      this.customer.walkOut(() => {
        if (this.closingTriggered) {
          this.finishDay();
        } else {
          this.phase = 'playing';
          this.el.hudBottom.classList.remove('hidden');
          this.spawnNextCustomer();
        }
      });
    }, 2400);
  }

  private finishDay(): void {
    this.phase = 'receipt';
    this.clearCounter();
    this.customer.clearMesh();
    this.el.hudBottom.classList.add('hidden');
    this.el.orderBubble.classList.add('hidden');
    this.el.reactionBanner.classList.add('hidden');
    this.el.hintPill.classList.add('hidden');
    this.el.ironGauge.classList.add('hidden');

    const avg =
      this.daySummary.servedCount > 0
        ? (this.daySummary.starSum / this.daySummary.servedCount).toFixed(1)
        : '—';

    this.el.receiptTitle.textContent = `Day ${this.save.day} Closed`;
    this.el.receiptSubtitle.textContent =
      this.daySummary.disasters > 0
        ? `${this.daySummary.disasters} hilarious disaster${this.daySummary.disasters > 1 ? 's' : ''} survived.`
        : 'Smooth cozy shift. Griddle resting.';
    this.el.recServed.textContent = String(this.daySummary.servedCount);
    this.el.recSales.textContent = String(this.daySummary.salesCoins);
    this.el.recTips.textContent = String(this.daySummary.tipCoins);
    this.el.recBonks.textContent = String(this.daySummary.faceBonks);
    this.el.recDisasters.textContent = String(this.daySummary.disasters);
    this.el.recStars.textContent = avg === '—' ? '—' : `${avg} ★`;
    this.el.recTotalCoins.textContent = `${this.save.coins}`;

    const recent = this.daySummary.reviews.slice(-3).reverse();
    this.el.receiptReviewList.innerHTML =
      recent.length === 0
        ? '<li class="review-card"><p class="review-body">"No waffles served yet, but the awning looked adorable."</p></li>'
        : recent
            .map(
              (r) =>
                `<li class="review-card"><div class="review-top"><span>${r.author} (${SPECIES_DATA[r.species].label})</span><span class="review-stars">${'★'.repeat(r.stars)}</span></div><p class="review-body">"${r.text}"</p></li>`,
            )
            .join('');

    // Advance saved day number for the next shift
    this.save.day += 1;
    this.persistSave();
    this.el.btnShopNextDay.textContent = `Open Day ${this.save.day}`;
    this.el.btnSkipToNextDay.textContent = `Start Day ${this.save.day}`;
    this.el.screenReceipt.classList.remove('hidden');
  }

  private openShop(): void {
    this.hideAllModals();
    this.phase = 'shop';
    this.el.hudTop.classList.add('hidden');
    this.el.hudBottom.classList.add('hidden');
    this.el.shopCoinsVal.textContent = String(this.save.coins);
    this.el.btnShopNextDay.textContent = `Open Day ${this.save.day}`;
    this.renderShopItems();
    this.el.screenShop.classList.remove('hidden');
  }

  private renderShopItems(): void {
    const items: Array<{
      emoji: string;
      name: string;
      desc: string;
      price: number;
      owned: boolean;
      wildcard?: boolean;
      buy: () => void;
    }> = [];

    if (this.shopTab === 'ingredients') {
      for (const b of BATTER_LIST) {
        if (b.price === 0) continue;
        items.push({
          emoji: b.emoji,
          name: `${b.name} Batter`,
          desc: b.desc,
          price: b.price,
          owned: this.save.unlockedBatters.includes(b.id),
          buy: () => {
            this.save.unlockedBatters.push(b.id);
          },
        });
      }
      for (const s of SYRUP_LIST) {
        if (s.price === 0) continue;
        items.push({
          emoji: s.emoji,
          name: `${s.name} Syrup`,
          desc: s.desc,
          price: s.price,
          owned: this.save.unlockedSyrups.includes(s.id),
          buy: () => {
            this.save.unlockedSyrups.push(s.id);
          },
        });
      }
      for (const t of TOPPING_LIST) {
        if (t.price === 0) continue;
        items.push({
          emoji: t.emoji,
          name: t.name,
          desc: t.desc,
          price: t.price,
          owned: this.save.unlockedToppings.includes(t.id),
          wildcard: t.wildcard,
          buy: () => {
            this.save.unlockedToppings.push(t.id);
          },
        });
      }
    } else if (this.shopTab === 'kitchen') {
      for (const u of UPGRADE_LIST) {
        items.push({
          emoji: u.emoji,
          name: u.name,
          desc: u.desc,
          price: u.price,
          owned: this.save.upgrades.includes(u.id),
          buy: () => {
            this.save.upgrades.push(u.id);
          },
        });
      }
    } else {
      for (const d of DECOR_LIST) {
        items.push({
          emoji: d.emoji,
          name: d.name,
          desc: d.desc,
          price: d.price,
          owned: this.save.decor.includes(d.id),
          buy: () => {
            this.save.decor.push(d.id);
          },
        });
      }
    }

    this.el.shopItems.innerHTML = '';
    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'shop-item';
      card.innerHTML = `
        <div class="shop-item-icon">${item.emoji}</div>
        <div class="shop-item-info">
          <div class="shop-item-title">
            ${item.name}
            ${item.wildcard ? '<span class="shop-wildcard-tag">Wildcard</span>' : ''}
          </div>
          <div class="shop-item-desc">${item.desc}</div>
        </div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `shop-buy-btn${item.owned ? ' owned' : ''}`;
      btn.textContent = item.owned ? 'Owned' : `${item.price}`;
      btn.disabled = item.owned || this.save.coins < item.price;
      if (!item.owned) {
        btn.addEventListener('click', () => {
          if (this.save.coins < item.price) return;
          this.save.coins -= item.price;
          item.buy();
          this.persistSave();
          this.applySaveToWorld();
          this.sound.play('cash_register', 0.85);
          this.renderShopItems();
        });
      }
      card.appendChild(btn);
      this.el.shopItems.appendChild(card);
    }
  }

  private openSettings(): void {
    if (this.phase === 'paused') return;
    this.previousPhaseBeforePause = this.phase;
    this.phase = 'paused';
    this.syncSettingsButtons();
    this.el.btnEndDayEarly.classList.toggle('hidden', this.previousPhaseBeforePause !== 'playing');
    this.el.screenSettings.classList.remove('hidden');
  }

  private closeSettings(): void {
    this.el.screenSettings.classList.add('hidden');
    if (this.phase === 'paused') {
      this.phase = this.previousPhaseBeforePause;
    }
  }

  private syncSettingsButtons(): void {
    this.el.btnToggleSfx.textContent = this.save.sfxEnabled ? 'On' : 'Off';
    this.el.btnToggleSfx.classList.toggle('active', this.save.sfxEnabled);
    this.el.btnToggleBgm.textContent = this.save.bgmEnabled ? 'On' : 'Off';
    this.el.btnToggleBgm.classList.toggle('active', this.save.bgmEnabled);
    this.el.btnToggleHints.textContent = this.save.hintsEnabled ? 'On' : 'Off';
    this.el.btnToggleHints.classList.toggle('active', this.save.hintsEnabled);
  }

  private renderBatterStrip(): void {
    this.el.batterStrip.innerHTML = '';
    for (const id of this.save.unlockedBatters) {
      const def = BATTERS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `batter-${id}`;
      btn.className = `batter-pill${this.iron.selectedBatter === id ? ' active' : ''}`;
      btn.innerHTML = `<span class="batter-swatch" style="background:${def.swatchHex}"></span><span>${def.name}</span>`;
      btn.addEventListener('click', () => {
        this.sound.play('ui_pop');
        this.iron.setBatter(id as BatterId);
        this.renderBatterStrip();
      });
      this.el.batterStrip.appendChild(btn);
    }
  }

  private renderIngredientTray(): void {
    this.el.ingredientTray.innerHTML = '';
    const order = this.currentCustomer?.order;

    for (const id of this.save.unlockedSyrups) {
      const def = SYRUPS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `tool-syrup-${id}`;
      btn.className = 'tray-item';
      if (this.activeTool.kind === 'syrup' && this.activeTool.id === id) {
        btn.classList.add('active');
      }
      if (order?.syrup === id) btn.classList.add('needed');
      btn.innerHTML = `
        <span class="tray-item-emoji">${def.emoji}</span>
        <span class="tray-item-name">${def.name}</span>
        <span class="tray-item-kind">Syrup</span>
      `;
      btn.addEventListener('click', () => {
        this.sound.play('ui_pop');
        if (this.activeTool.kind === 'syrup' && this.activeTool.id === id) {
          this.selectTool({ kind: 'none' });
        } else {
          this.selectTool({ kind: 'syrup', id });
        }
      });
      this.el.ingredientTray.appendChild(btn);
    }

    for (const id of this.save.unlockedToppings) {
      const def = TOPPINGS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `tool-topping-${id}`;
      btn.className = 'tray-item';
      if (this.activeTool.kind === 'topping' && this.activeTool.id === id) {
        btn.classList.add('active');
      }
      if (order?.toppings.includes(id)) btn.classList.add('needed');
      btn.innerHTML = `
        <span class="tray-item-emoji">${def.emoji}</span>
        <span class="tray-item-name">${def.name}</span>
        <span class="tray-item-kind">Flick</span>
      `;
      btn.addEventListener('click', () => {
        this.sound.play('ui_pop');
        if (this.activeTool.kind === 'topping' && this.activeTool.id === id) {
          this.selectTool({ kind: 'none' });
        } else {
          this.selectTool({ kind: 'topping', id });
        }
      });
      this.el.ingredientTray.appendChild(btn);
    }
  }

  private selectTool(tool: ActiveTool): void {
    this.activeTool = tool;
    if (tool.kind === 'syrup') {
      this.syrup.setActiveSyrup(tool.id);
      this.toppings.setHeldTopping(null);
      this.el.trayStatusLabel.textContent = `Drag over waffle to squirt ${SYRUPS[tool.id].name}`;
      this.el.btnClearTool.classList.remove('hidden');
    } else if (tool.kind === 'topping') {
      this.syrup.setActiveSyrup(null);
      this.toppings.setHeldTopping(tool.id);
      this.el.trayStatusLabel.textContent = `Swipe up ↑ to flick ${TOPPINGS[tool.id].name}!`;
      this.el.btnClearTool.classList.remove('hidden');
    } else {
      this.syrup.setActiveSyrup(null);
      this.toppings.setHeldTopping(null);
      this.el.trayStatusLabel.textContent = 'Pick syrup or flick a topping';
      this.el.btnClearTool.classList.add('hidden');
    }
    this.renderIngredientTray();
    this.syncHintPill();
  }

  private syncOrderChips(): void {
    const cust = this.currentCustomer;
    if (!cust) return;
    const o = cust.order;
    const tStats = this.toppings.getStats();
    const placed = [...tStats.toppingsOnWaffle];

    const chips: string[] = [];
    const batterDone = this.iron.cookedWaffle?.batter === o.batter;
    chips.push(
      `<span class="order-chip${batterDone ? ' done' : ''}"><span class="order-chip-emoji">${BATTERS[o.batter].emoji}</span>${BATTERS[o.batter].name}</span>`,
    );
    if (o.wantsCrispy) {
      const crispDone = this.iron.cookedWaffle?.doneness === 'crispy';
      chips.push(`<span class="order-chip${crispDone ? ' done' : ''}">🔥 Crispy</span>`);
    }
    if (o.syrup) {
      const sDone = this.syrup.dropsOnWaffle[o.syrup] >= 2;
      chips.push(
        `<span class="order-chip${sDone ? ' done' : ''}"><span class="order-chip-emoji">${SYRUPS[o.syrup].emoji}</span>${SYRUPS[o.syrup].name}</span>`,
      );
    }
    for (const tId of o.toppings) {
      const idx = placed.indexOf(tId);
      const done = idx !== -1;
      if (done) placed.splice(idx, 1);
      chips.push(
        `<span class="order-chip${done ? ' done' : ''}"><span class="order-chip-emoji">${TOPPINGS[tId].emoji}</span>${TOPPINGS[tId].name}</span>`,
      );
    }

    this.el.orderIcons.innerHTML = chips.join('');
  }

  private syncKitchenUI(): void {
    const st = this.iron.state;
    const hasWaffle = Boolean(this.iron.cookedWaffle);

    this.el.batterStrip.classList.toggle('hidden', st !== 'empty' || this.save.unlockedBatters.length <= 1);
    this.el.ingredientTrayWrap.classList.toggle('hidden', !hasWaffle);
    this.el.btnServe.classList.toggle('hidden', !hasWaffle);
    this.el.btnPigeon.classList.toggle('hidden', !hasWaffle && st === 'empty');

    this.el.btnIronAction.classList.remove('ready', 'warn', 'hidden');
    if (st === 'empty') {
      this.el.btnIronAction.textContent = 'Hold to Pour Batter';
    } else if (st === 'pouring') {
      this.el.btnIronAction.textContent = 'Keep Pouring...';
      this.el.btnIronAction.classList.add('ready');
    } else if (st === 'ready_to_close') {
      this.el.btnIronAction.textContent = 'Close Iron Lid';
      this.el.btnIronAction.classList.add('ready');
    } else if (st === 'cooking') {
      if (this.iron.doneness === 'golden') {
        this.el.btnIronAction.textContent = 'Pop Out Golden!';
        this.el.btnIronAction.classList.add('ready');
      } else if (this.iron.doneness === 'crispy' || this.iron.doneness === 'burnt') {
        this.el.btnIronAction.textContent = this.iron.doneness === 'burnt' ? 'Rescue Waffle!' : 'Pop Out Now!';
        this.el.btnIronAction.classList.add('warn');
      } else {
        this.el.btnIronAction.textContent = 'Cooking... (Tap to Pop)';
      }
    } else {
      this.el.btnIronAction.classList.add('hidden');
    }

    // Iron meter gauge visibility
    const showGauge = st === 'pouring' || st === 'ready_to_close' || st === 'cooking';
    this.el.ironGauge.classList.toggle('hidden', !showGauge);

    this.syncOrderChips();
    this.syncHintPill();
  }

  private syncHintPill(): void {
    const show = this.save.hintsEnabled && !this.save.completedFirstOrder && this.phase === 'playing';
    if (!show) {
      this.el.hintPill.classList.add('hidden');
      return;
    }

    const st = this.iron.state;
    const cust = this.currentCustomer;
    let msg = '';
    if (st === 'empty' || st === 'pouring') {
      msg = 'Hold button or iron to pour batter';
    } else if (st === 'ready_to_close') {
      msg = 'Tap to clamp the waffle iron shut!';
    } else if (st === 'cooking') {
      msg = this.iron.doneness === 'golden' ? 'Golden sweet spot! Tap to pop!' : 'Watch the green sweet spot!';
    } else if (this.iron.cookedWaffle && cust) {
      const needSyrup = cust.order.syrup && this.syrup.dropsOnWaffle[cust.order.syrup] < 2;
      const tStats = this.toppings.getStats();
      const missingTop = cust.order.toppings.some((t) => !tStats.toppingsOnWaffle.includes(t));
      if (needSyrup && this.activeTool.kind !== 'syrup') {
        msg = 'Tap Maple Syrup in the tray below!';
      } else if (this.activeTool.kind === 'syrup' && needSyrup) {
        msg = 'Drag across the waffle to drizzle!';
      } else if (missingTop && this.activeTool.kind !== 'topping') {
        msg = 'Pick a topping below to flick!';
      } else if (this.activeTool.kind === 'topping') {
        msg = 'Swipe up ↑ to flick (don’t bonk Barnaby!)';
      } else {
        msg = 'Tap Serve! or ring the brass bell!';
      }
    }

    this.el.hintPill.textContent = msg;
    this.el.hintPill.classList.toggle('hidden', !msg);
  }

  private showToast(text: string): void {
    if (this.toastTimeout !== null) {
      window.clearTimeout(this.toastTimeout);
    }
    this.el.comedyToast.textContent = text;
    this.el.comedyToast.classList.remove('hidden');
    // Force re-trigger pop animation
    void this.el.comedyToast.offsetWidth;
    this.toastTimeout = window.setTimeout(() => {
      this.el.comedyToast.classList.add('hidden');
    }, 1150);
  }

  private updateIronGaugeUI(): void {
    const st = this.iron.state;
    if (st === 'pouring' || st === 'ready_to_close') {
      this.el.ironGaugeLabel.textContent = 'Pour';
      this.el.ironGaugeSweet.style.bottom = '43%';
      this.el.ironGaugeSweet.style.height = '35%';
      const pct = THREE.MathUtils.clamp((this.iron.fillAmount / 1.35) * 100, 0, 100);
      this.el.ironGaugeFill.style.height = `${pct}%`;
      this.el.ironGaugeFill.style.background =
        this.iron.pourQuality === 'perfect' ? '#6D8768' : this.iron.pourQuality === 'mega' ? '#C46344' : '#DFAA47';
    } else if (st === 'cooking') {
      const th = this.iron.getCookThresholds();
      this.el.ironGaugeLabel.textContent = this.iron.doneness.toUpperCase();
      this.el.ironGaugeSweet.style.bottom = `${(th.goldenStart / 1.2) * 100}%`;
      this.el.ironGaugeSweet.style.height = `${((th.crispyStart - th.goldenStart) / 1.2) * 100}%`;
      const pct = THREE.MathUtils.clamp((this.iron.cookTime / 1.2) * 100, 0, 100);
      this.el.ironGaugeFill.style.height = `${pct}%`;
      this.el.ironGaugeFill.style.background =
        this.iron.doneness === 'golden'
          ? '#6D8768'
          : this.iron.doneness === 'crispy'
            ? '#E07A4B'
            : this.iron.doneness === 'burnt'
              ? '#B83333'
              : '#DFAA47';
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;

    if (this.phase === 'paused') {
      this.cafe.render();
      return;
    }

    this.totalTime += dt;

    if (this.phase === 'playing') {
      // Shift clock progress
      this.dayElapsed += dt;
      const t = THREE.MathUtils.clamp(this.dayElapsed / DAY_DURATION_SECONDS, 0, 1);
      this.el.hudClockFill.style.width = `${t * 100}%`;
      this.el.hudClockIcon.textContent = t < 0.6 ? '☀️' : t < 0.88 ? '🌇' : '🌙';
      this.cafe.updateDayProgress(t);
      if (t >= 1 && !this.closingTriggered) {
        this.closingTriggered = true;
        this.el.hudLastOrder.classList.remove('hidden');
        this.showToast('Last Order!');
      }

      // Gentle customer patience meter
      if (this.currentCustomer) {
        this.customerWaitTime += dt;
        const ratio = THREE.MathUtils.clamp(
          1 - this.customerWaitTime / this.currentCustomer.patienceSeconds,
          0,
          1,
        );
        this.el.patienceFill.style.width = `${ratio * 100}%`;
        this.el.patienceFill.style.background =
          ratio > 0.45 ? '#6D8768' : ratio > 0.2 ? '#DFAA47' : '#C95B6B';
        this.customer.setImpatient(ratio < 0.28);
      }

      if (this.iron.state === 'pouring') {
        this.sound.tickPour(dt);
      } else if (this.iron.state === 'cooking') {
        this.sound.tickSizzle(dt);
        this.syncKitchenUI();
      }
      this.updateIronGaugeUI();

      // Update live customer head bonk collider position
      this.toppings.setCustomerHead(true, this.customer.getHeadWorldCenter(), 0.44);
    } else {
      this.toppings.setCustomerHead(false, new THREE.Vector3(0, -10, 0), 0.1);
    }

    this.iron.update(dt, this.totalTime);
    this.syrup.update(dt);
    this.toppings.update(dt);
    this.customer.update(dt);
    this.pigeon.update(dt);
    this.cafe.update(dt);
    this.cafe.render();
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.sound.dispose();
    this.cafe.dispose();
  }
}
