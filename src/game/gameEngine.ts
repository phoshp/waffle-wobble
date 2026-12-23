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
  BatterId,
  CustomerProfile,
  DaySummary,
  GamePhase,
  SaveData,
  ServedWaffleReport,
  SyrupId,
  ToppingId,
} from '../types';
import { AnimalCustomer } from './animalBuilder';
import { ToppingPhysicsSystem } from './physicsToppings';
import { UnderCounterPigeon } from './pigeonBin';
import { CafeScene, HATCH_HOME, PLATE_HOME } from './scene';
import { evaluateServedWaffle } from './scoring';
import { WaffleIronSystem } from './waffleIron';
import { CounterWorkbench } from './workbench';

const DAY_DURATION_SECONDS = 155;

type DragMode = 'none' | 'pitcher' | 'syrup' | 'topping' | 'plate';

export class WaffleWobbleEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly cafe: CafeScene;
  private readonly iron: WaffleIronSystem;
  private readonly workbench: CounterWorkbench;
  private readonly toppings: ToppingPhysicsSystem;
  private readonly customer: AnimalCustomer;
  private readonly pigeon: UnderCounterPigeon;
  private readonly sound: SoundEngine;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.14);
  private readonly planeHit = new THREE.Vector3();

  private save: SaveData;
  private phase: GamePhase = 'title';
  private previousPhaseBeforePause: GamePhase = 'playing';
  private dayElapsed = 0;
  private ordersThisDay = 0;
  private closingTriggered = false;
  private currentCustomer: CustomerProfile | null = null;
  private customerWaitTime = 0;
  private shopTab: 'ingredients' | 'kitchen' | 'decor' = 'ingredients';

  private daySummary: DaySummary = this.emptySummary(1);
  private rafId = 0;
  private lastFrameTime = 0;
  private totalTime = 0;
  private toastTimeout: number | null = null;
  private reactionTimeout: number | null = null;

  // Unified physical pointer state
  private pointerDown = false;
  private dragMode: DragMode = 'none';
  private activePointerId = -1;
  private dragStartClientY = 0;
  private dragPlateLastDx = 0;
  private dragPlateLastDz = 0;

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
    this.workbench = new CounterWorkbench(this.cafe.scene);
    this.toppings = new ToppingPhysicsSystem(this.cafe.scene);
    this.customer = new AnimalCustomer(this.cafe.scene);
    this.pigeon = new UnderCounterPigeon(this.cafe.scene);

    this.el = this.bindElements();
    this.wireSystemCallbacks();
    this.wireUiEvents();
    this.wireCanvasPointerEvents();
    this.applySaveToWorld();
    this.refreshTitleScreen();

    // Friendly preview customer idling behind the sunlit café sill on title screen
    const previewCustomer = generateCustomer(1, 0, ['vanilla'], ['maple'], ['butter', 'strawberry']);
    this.customer.spawn(previewCustomer);
    this.cafe.setCameraMode('overview');
    this.cafe.updateDayProgress(0.16);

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
      this.cafe.setBellReady(true);
      this.cafe.setCameraMode('plate');
      this.syncOrderChips();
      this.syncHintPill();
      if (info.pourQuality === 'tiny') this.showToast('Shrinkflation Waffle!');
      else if (info.pourQuality === 'mega') this.showToast('MEGA LUMPY!');
      else if (info.doneness === 'burnt') this.showToast('Hockey Puck!');
    };

    this.workbench.onSquirtTick = () => {
      this.sound.playSquirtTick();
      this.syncOrderChips();
      this.syncHintPill();
    };

    this.toppings.onToppingPickup = () => {
      this.sound.play('ui_pop', 0.7);
    };

    this.toppings.onToppingStick = () => {
      this.sound.play('topping_boing', 0.75);
      this.iron.triggerWaffleWobble(1.9);
      this.syncOrderChips();
      this.syncHintPill();
    };

    this.toppings.onToppingSplat = () => {
      this.sound.play('topping_splat', 0.65);
    };

    this.toppings.onFaceBonk = (_id, mesh, hitWorld) => {
      this.sound.play('face_bonk', 1.0);
      this.sound.play('voice_shocked', 0.82);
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
      this.el.orderBubble.classList.add('hidden');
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

  /**
   * 100% Diegetic Physical Counter Pointer Routing:
   * Grab pitchers, squeeze bottles, ceramic topping bowls, iron lid, brass bell, scraps hatch,
   * or slide the ceramic plate itself!
   */
  private wireCanvasPointerEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.unlock();
      if (this.phase !== 'playing') return;

      this.activePointerId = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      this.pointerDown = true;
      this.dragMode = 'none';
      this.dragStartClientY = e.clientY;
      this.dragPlateLastDx = 0;
      this.dragPlateLastDz = 0;

      const hit = this.raycastDiegeticObject(e.clientX, e.clientY);
      if (!hit) return;

      const { role, id } = hit;

      // 1. Physical Topping Bowl -> grab hero-sculpted topping directly off the rack!
      if (role === 'bowl' && id) {
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, 0.25);
        this.workbench.popBowl(id as ToppingId);
        this.toppings.beginGrab(
          id as ToppingId,
          pt ?? new THREE.Vector3(0, 0.4, 1.3),
        );
        this.dragMode = 'topping';
        this.syncHintPill();
        return;
      }

      // 2. Physical Syrup Squeeze Bottle -> lift & invert to drizzle glossy ribbons!
      if (role === 'syrup' && id) {
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, 0.2);
        this.workbench.beginSyrupGrab(
          id as SyrupId,
          pt ?? new THREE.Vector3(0.6, 0.5, 0.78),
        );
        this.sound.play('ui_pop', 0.65);
        this.dragMode = 'syrup';
        this.syncHintPill();
        return;
      }

      // 3. Physical Batter Pitcher -> lift & drag over open waffle iron to pour!
      if (role === 'pitcher' && id) {
        this.workbench.beginPitcherGrab(id as BatterId);
        this.sound.play('ui_pop', 0.65);
        this.dragMode = 'pitcher';
        this.cafe.setCameraMode('iron');
        this.syncHintPill();
        return;
      }

      // 4. Polished Brass Service Bell -> ring & serve plated waffle!
      if (role === 'bell') {
        this.cafe.triggerBellPress();
        if (this.iron.cookedWaffle) {
          this.serveCurrentWaffle();
        } else {
          this.sound.play('bell_ding', 0.55);
          this.showToast('Cook a waffle first!');
        }
        return;
      }

      // 5. Flush Brass "SCRAPS" Hatch -> summon Under-Counter Pigeon!
      if (role === 'pigeon') {
        if (this.iron.cookedWaffle || this.iron.state !== 'empty') {
          this.triggerPigeonScrap();
        } else {
          this.sound.play('pigeon_coo', 0.5);
          this.pigeon.gobbleTrash(() => undefined);
        }
        return;
      }

      // 6. Retro Enamel Waffle Iron -> tap to clamp lid shut or pop waffle to plate!
      if (role === 'iron') {
        if (this.iron.state === 'ready_to_close' || this.iron.state === 'pouring') {
          if (this.iron.closeAndCook()) {
            this.sound.play('iron_close', 0.92);
            this.syncHintPill();
          }
        } else if (this.iron.state === 'cooking') {
          const w = this.iron.popOpen();
          if (w) {
            this.sound.play('iron_open', 0.85);
            this.syncHintPill();
          }
        } else if (this.iron.state === 'empty') {
          this.showToast('Drag batter pitcher here!');
        }
        return;
      }

      // 7. Ceramic Plate with waffle -> slide upward to serve OR drag left to scraps hatch!
      if (role === 'plate' && this.iron.cookedWaffle) {
        this.dragMode = 'plate';
        return;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.pointerDown || e.pointerId !== this.activePointerId || this.phase !== 'playing') {
        return;
      }

      const rect = this.canvas.getBoundingClientRect();
      const normY = (e.clientY - rect.top) / rect.height;

      if (this.dragMode === 'pitcher') {
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, 0.22);
        if (pt) {
          const canPour =
            this.iron.state === 'empty' ||
            this.iron.state === 'pouring' ||
            this.iron.state === 'ready_to_close';
          this.workbench.movePitcherGrab(pt, canPour);
        }
      } else if (this.dragMode === 'syrup') {
        const waffle = this.iron.cookedWaffle;
        const yLvl = waffle ? waffle.topY : 0.14;
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, yLvl);
        if (pt) {
          this.workbench.moveSyrupGrab(pt, yLvl, waffle ? waffle.radius : 0.33, Boolean(waffle));
        }
      } else if (this.dragMode === 'topping') {
        const yLvl = this.iron.cookedWaffle ? this.iron.cookedWaffle.topY : 0.16;
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, yLvl);
        if (pt) {
          this.toppings.moveGrab(pt, normY);
        }
      } else if (this.dragMode === 'plate' && this.iron.cookedWaffle) {
        const pt = this.raycastCounterPlane(e.clientX, e.clientY, PLATE_HOME.y + 0.05);
        if (pt) {
          const dx = THREE.MathUtils.clamp(pt.x - PLATE_HOME.x, -1.2, 0.35);
          const dz = THREE.MathUtils.clamp(pt.z - PLATE_HOME.z, -0.58, 0.15);
          const ddx = dx - this.dragPlateLastDx;
          const ddz = dz - this.dragPlateLastDz;
          this.dragPlateLastDx = dx;
          this.dragPlateLastDz = dz;
          this.cafe.setPlateSlide(dx, 0, dz);
          this.iron.cookedWaffle.mesh.position.x += ddx;
          this.iron.cookedWaffle.mesh.position.z += ddz;
          this.workbench.shiftWaffleDrops(ddx, ddz);
          this.toppings.shiftWaffleToppings(ddx, ddz);
        }
      }
    });

    const endPointer = (e: PointerEvent) => {
      if (!this.pointerDown || e.pointerId !== this.activePointerId) return;
      this.pointerDown = false;
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }

      if (this.dragMode === 'pitcher') {
        this.workbench.endPitcherGrab();
        this.iron.finishBatterStream();
        this.syncHintPill();
      } else if (this.dragMode === 'syrup') {
        this.workbench.endSyrupGrab();
        this.syncOrderChips();
        this.syncHintPill();
      } else if (this.dragMode === 'topping') {
        this.toppings.releaseGrab();
        this.syncOrderChips();
        this.syncHintPill();
      } else if (this.dragMode === 'plate' && this.iron.cookedWaffle) {
        const curX = PLATE_HOME.x + this.dragPlateLastDx;
        const curZ = PLATE_HOME.z + this.dragPlateLastDz;
        const distToHatch = Math.hypot(curX - HATCH_HOME.x, curZ - HATCH_HOME.z);
        const slidUp = this.dragStartClientY - e.clientY > 65 || this.dragPlateLastDz < -0.32;

        if (distToHatch < 0.62) {
          this.triggerPigeonScrap();
        } else if (slidUp) {
          this.serveCurrentWaffle();
        } else {
          // Gently snap plate & waffle back to marble spot
          this.cafe.setPlateSlide(0, 0, 0);
          this.iron.cookedWaffle.mesh.position.x -= this.dragPlateLastDx;
          this.iron.cookedWaffle.mesh.position.z -= this.dragPlateLastDz;
          this.workbench.shiftWaffleDrops(-this.dragPlateLastDx, -this.dragPlateLastDz);
          this.toppings.shiftWaffleToppings(-this.dragPlateLastDx, -this.dragPlateLastDz);
        }
      }

      this.dragMode = 'none';
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);
  }

  private setPointerNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastDiegeticObject(
    clientX: number,
    clientY: number,
  ): { role: string; id?: string } | null {
    this.setPointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.cafe.camera);

    const targets: THREE.Object3D[] = [
      ...this.workbench.hitMeshes,
      this.cafe.bellHitMesh,
      this.pigeon.hitMesh,
      this.iron.hitMesh,
      this.cafe.plateHitMesh,
    ];
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    const ud = hits[0].object.userData as { role?: string; id?: string };
    return ud.role ? { role: ud.role, id: ud.id } : null;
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
      // Ignore storage quota errors
    }
  }

  private applySaveToWorld(): void {
    this.cafe.setDecorOwned(this.save.decor);
    this.workbench.syncUnlocked(
      this.save.unlockedBatters,
      this.save.unlockedSyrups,
      this.save.unlockedToppings,
    );
    this.iron.setUpgrades(
      this.save.upgrades.includes('fast_iron'),
      this.save.upgrades.includes('burn_ding'),
    );
    this.workbench.setMegaNozzle(this.save.upgrades.includes('mega_syrup'));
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

    this.applySaveToWorld();
    this.spawnNextCustomer();
  }

  private spawnNextCustomer(): void {
    this.clearCounter();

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

    this.el.orderName.textContent = profile.name;
    this.el.orderSpeciesBadge.textContent = SPECIES_DATA[profile.species].label;
    this.el.orderQuote.textContent = `"${profile.quote}"`;
    this.el.patienceFill.style.width = '100%';
    this.el.patienceFill.style.background = '#6D8768';
    this.el.orderBubble.classList.remove('hidden');
    this.el.reactionBanner.classList.add('hidden');

    this.syncOrderChips();
    this.syncHintPill();
    this.cafe.setCameraMode('overview');
  }

  private clearCounter(): void {
    if (this.reactionTimeout !== null) {
      window.clearTimeout(this.reactionTimeout);
      this.reactionTimeout = null;
    }
    this.workbench.endPitcherGrab();
    this.workbench.endSyrupGrab();
    this.workbench.clearSyrup();
    this.iron.clearCookedWaffle();
    this.iron.resetIron();
    this.toppings.clearAll();
    this.toppings.setWaffleCollider(false, 0.34, 0.12, 0.2);
    this.cafe.setBellReady(false);
    this.cafe.resetPlate();
  }

  private triggerPigeonScrap(): void {
    this.sound.play('pigeon_coo', 0.9);
    this.showToast('Pigeon Snack Time!');
    this.workbench.endPitcherGrab();
    this.workbench.endSyrupGrab();
    this.pigeon.gobbleTrash(() => {
      this.iron.clearCookedWaffle();
      this.iron.resetIron();
      this.workbench.clearSyrup();
      this.toppings.clearAll();
      this.toppings.setWaffleCollider(false, 0.34, 0.12, 0.2);
      this.cafe.setBellReady(false);
      this.cafe.resetPlate();
      this.cafe.setCameraMode('overview');
      this.syncOrderChips();
      this.syncHintPill();
    });
  }

  private serveCurrentWaffle(): void {
    const waffle = this.iron.cookedWaffle;
    const cust = this.currentCustomer;
    if (!waffle || !cust) return;

    this.workbench.endPitcherGrab();
    this.workbench.endSyrupGrab();
    this.toppings.cancelGrab();
    this.cafe.setBellReady(false);
    this.sound.play('bell_ding', 0.95);
    this.cafe.triggerBellPress();
    this.phase = 'reacting';
    this.el.orderBubble.classList.add('hidden');
    this.el.hintPill.classList.add('hidden');

    // Slide plate cleanly toward customer sill
    const targetDx = -0.35;
    const targetDz = -0.52;
    const remDx = targetDx - this.dragPlateLastDx;
    const remDz = targetDz - this.dragPlateLastDz;
    this.cafe.setPlateSlide(targetDx, 0, targetDz);
    waffle.mesh.position.x += remDx;
    waffle.mesh.position.z += remDz;
    this.workbench.shiftWaffleDrops(remDx, remDz);
    this.toppings.shiftWaffleToppings(remDx, remDz);
    this.dragPlateLastDx = 0;
    this.dragPlateLastDz = 0;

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
      syrupDropsOnWaffle: { ...this.workbench.dropsOnWaffle },
      syrupDropsMissed: this.workbench.dropsMissed,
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

    this.cafe.setCameraMode('reaction');
    this.customer.setLookTarget(null);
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
          this.spawnNextCustomer();
        }
      });
    }, 2400);
  }

  private finishDay(): void {
    this.phase = 'receipt';
    this.clearCounter();
    this.customer.clearMesh();
    this.el.orderBubble.classList.add('hidden');
    this.el.reactionBanner.classList.add('hidden');
    this.el.hintPill.classList.add('hidden');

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
          buy: () => this.save.unlockedBatters.push(b.id),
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
          buy: () => this.save.unlockedSyrups.push(s.id),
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
          buy: () => this.save.unlockedToppings.push(t.id),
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
          buy: () => this.save.upgrades.push(u.id),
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
          buy: () => this.save.decor.push(d.id),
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
      const sDone = this.workbench.dropsOnWaffle[o.syrup] >= 2;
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

  private syncHintPill(): void {
    const show = this.save.hintsEnabled && !this.save.completedFirstOrder && this.phase === 'playing';
    if (!show) {
      this.el.hintPill.classList.add('hidden');
      return;
    }

    const st = this.iron.state;
    const cust = this.currentCustomer;
    let msg = '';
    if (st === 'empty') {
      msg = 'Drag the batter pitcher over the waffle iron';
    } else if (st === 'pouring') {
      msg = 'Hold to pour until plump — release to stop';
    } else if (st === 'ready_to_close') {
      msg = 'Tap the waffle iron lid to start cooking!';
    } else if (st === 'cooking') {
      msg =
        this.iron.doneness === 'golden'
          ? 'Dial is in GREEN! Tap iron to pop waffle!'
          : 'Watch the analog dial sweep into green!';
    } else if (this.iron.cookedWaffle && cust) {
      const needSyrup = cust.order.syrup && this.workbench.dropsOnWaffle[cust.order.syrup] < 2;
      const tStats = this.toppings.getStats();
      const missingTop = cust.order.toppings.some((t) => !tStats.toppingsOnWaffle.includes(t));
      if (needSyrup) {
        msg = 'Grab the syrup bottle & drizzle over waffle!';
      } else if (missingTop) {
        msg = 'Drag toppings from ceramic bowls onto waffle!';
      } else {
        msg = 'Tap the brass bell (or slide plate up) to serve!';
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
    void this.el.comedyToast.offsetWidth;
    this.toastTimeout = window.setTimeout(() => {
      this.el.comedyToast.classList.add('hidden');
    }, 1150);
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

      // Physical pitcher pouring into open iron!
      if (this.workbench.isActivelyPouringBatter()) {
        const pid = this.workbench.getActivePitcherId();
        if (pid && this.iron.addBatterStream(pid, dt)) {
          this.sound.tickPour(dt);
          this.syncHintPill();
        }
      } else if (this.iron.state === 'cooking') {
        this.sound.tickSizzle(dt);
        this.syncHintPill();
      }

      // Customer eyes & head track whatever pitcher, bottle, or topping you are holding!
      const heldPos = this.toppings.getGrabbedWorldPos() ?? this.workbench.getActiveHeldWorldPos();
      this.customer.setLookTarget(heldPos);
      this.toppings.setCustomerHead(true, this.customer.getHeadWorldCenter());
    } else {
      this.customer.setLookTarget(null);
      this.toppings.setCustomerHead(false, new THREE.Vector3(0, -10, 0));
    }

    this.workbench.update(dt, this.totalTime);
    this.iron.update(dt, this.totalTime);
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
