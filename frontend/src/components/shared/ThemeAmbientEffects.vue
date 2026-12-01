<script setup lang="ts">
import { computed } from 'vue';
import { useTheme } from '../../composables/useTheme';

const props = withDefaults(
  defineProps<{
    layer?: 'backdrop' | 'overlay';
  }>(),
  {
    layer: 'backdrop'
  }
);

const { currentTheme, animationsEnabled } = useTheme();

const activeEffect = computed(() => {
  if (!animationsEnabled.value) return 'none';
  return currentTheme.value.effect || 'none';
});

const isOverlay = computed(() => props.layer === 'overlay');

function seeded(index: number, offset: number): number {
  const x = Math.sin((index + 1) * 12.9898 + offset * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface FallingParticle {
  id: number;
  isCrystal?: boolean;
  color?: string;
  size: number;
  style: Record<string, string>;
  innerStyle: Record<string, string>;
}

const snowParticles = computed<FallingParticle[]>(() => {
  if (activeEffect.value !== 'snow' && activeEffect.value !== 'christmas') return [];
  const count = isOverlay.value ? 11 : activeEffect.value === 'christmas' ? 22 : 30;
  return Array.from({ length: count }, (_, i) => {
    const left = (seeded(i, 1) * 98 + 1).toFixed(2);
    const duration = (
      (activeEffect.value === 'christmas' ? 12 : 10) +
      seeded(i, 2) * 11
    ).toFixed(2);
    const delay = (-seeded(i, 3) * Number(duration)).toFixed(2);
    const swayDur = (3.4 + seeded(i, 4) * 3.6).toFixed(2);
    const swayDist = ((seeded(i, 5) > 0.5 ? 1 : -1) * (14 + seeded(i, 6) * 26)).toFixed(1);
    const driftX = ((seeded(i, 7) - 0.5) * 70).toFixed(1);
    const isCrystal = i % 3 === 0;
    const size = isCrystal ? Math.round(10 + seeded(i, 8) * 9) : Math.round(3 + seeded(i, 8) * 5);
    const baseOpacity = isOverlay.value
      ? 0.22 + seeded(i, 9) * 0.18
      : 0.42 + seeded(i, 9) * 0.45;
    const r0 = Math.round(seeded(i, 10) * 360);
    const r1 = r0 + (seeded(i, 11) > 0.5 ? 120 : -120);

    return {
      id: i,
      isCrystal,
      size,
      style: {
        left: `${left}%`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        '--dx': `${driftX}px`,
        '--p-opacity': baseOpacity.toFixed(2)
      },
      innerStyle: {
        width: `${size}px`,
        height: `${size}px`,
        animationDuration: `${swayDur}s`,
        '--sway': `${swayDist}px`,
        '--r0': `${r0}deg`,
        '--r1': `${r1}deg`
      }
    };
  });
});

const LEAF_PALETTE = ['#f97316', '#ea580c', '#dc2626', '#f59e0b', '#d97706'];

const leafParticles = computed<FallingParticle[]>(() => {
  if (activeEffect.value !== 'leaves') return [];
  const count = isOverlay.value ? 8 : 18;
  return Array.from({ length: count }, (_, i) => {
    const left = (seeded(i, 21) * 96 + 2).toFixed(2);
    const duration = (11 + seeded(i, 22) * 9).toFixed(2);
    const delay = (-seeded(i, 23) * Number(duration)).toFixed(2);
    const swayDur = (2.8 + seeded(i, 24) * 2.8).toFixed(2);
    const swayDist = ((seeded(i, 25) > 0.5 ? 1 : -1) * (24 + seeded(i, 26) * 38)).toFixed(1);
    const driftX = (25 + seeded(i, 27) * 80).toFixed(1);
    const size = Math.round(14 + seeded(i, 28) * 11);
    const baseOpacity = isOverlay.value
      ? 0.24 + seeded(i, 29) * 0.16
      : 0.58 + seeded(i, 29) * 0.32;
    const r0 = Math.round(-40 + seeded(i, 30) * 80);
    const r1 = r0 + (seeded(i, 31) > 0.5 ? 140 : -140);

    return {
      id: i,
      color: LEAF_PALETTE[i % LEAF_PALETTE.length],
      size,
      style: {
        left: `${left}%`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        '--dx': `${driftX}px`,
        '--p-opacity': baseOpacity.toFixed(2)
      },
      innerStyle: {
        width: `${size}px`,
        height: `${size}px`,
        animationDuration: `${swayDur}s`,
        '--sway': `${swayDist}px`,
        '--r0': `${r0}deg`,
        '--r1': `${r1}deg`
      }
    };
  });
});

const PETAL_PALETTE = ['#fbcfe8', '#f9a8d4', '#f472b6', '#fce7f3'];

const petalParticles = computed<FallingParticle[]>(() => {
  if (activeEffect.value !== 'petals') return [];
  const count = isOverlay.value ? 9 : 20;
  return Array.from({ length: count }, (_, i) => {
    const left = (seeded(i, 41) * 96 + 2).toFixed(2);
    const duration = (10 + seeded(i, 42) * 9).toFixed(2);
    const delay = (-seeded(i, 43) * Number(duration)).toFixed(2);
    const swayDur = (2.6 + seeded(i, 44) * 2.6).toFixed(2);
    const swayDist = ((seeded(i, 45) > 0.5 ? 1 : -1) * (20 + seeded(i, 46) * 32)).toFixed(1);
    const driftX = (15 + seeded(i, 47) * 65).toFixed(1);
    const size = Math.round(10 + seeded(i, 48) * 8);
    const baseOpacity = isOverlay.value
      ? 0.25 + seeded(i, 49) * 0.16
      : 0.52 + seeded(i, 49) * 0.36;
    const r0 = Math.round(seeded(i, 50) * 180);
    const r1 = r0 + (seeded(i, 51) > 0.5 ? 110 : -110);

    return {
      id: i,
      color: PETAL_PALETTE[i % PETAL_PALETTE.length],
      size,
      style: {
        left: `${left}%`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        '--dx': `${driftX}px`,
        '--p-opacity': baseOpacity.toFixed(2)
      },
      innerStyle: {
        width: `${size}px`,
        height: `${size}px`,
        animationDuration: `${swayDur}s`,
        '--sway': `${swayDist}px`,
        '--r0': `${r0}deg`,
        '--r1': `${r1}deg`
      }
    };
  });
});

interface GlowingOrb {
  id: number;
  style: Record<string, string>;
}

const fireflyParticles = computed<GlowingOrb[]>(() => {
  if (activeEffect.value !== 'fireflies') return [];
  const count = isOverlay.value ? 10 : 22;
  return Array.from({ length: count }, (_, i) => {
    const left = (seeded(i, 61) * 94 + 3).toFixed(2);
    const top = (24 + seeded(i, 62) * 68).toFixed(2);
    const size = Math.round(4 + seeded(i, 63) * 6);
    const duration = (6 + seeded(i, 64) * 7).toFixed(2);
    const delay = (-seeded(i, 65) * 10).toFixed(2);
    const moveX = ((seeded(i, 66) - 0.5) * 75).toFixed(1);
    const moveY = (-18 - seeded(i, 67) * 42).toFixed(1);
    const opacity = isOverlay.value ? 0.34 : 0.78;

    return {
      id: i,
      style: {
        left: `${left}%`,
        top: `${top}%`,
        width: `${size}px`,
        height: `${size}px`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        '--fx': `${moveX}px`,
        '--fy': `${moveY}px`,
        '--f-opacity': String(opacity)
      }
    };
  });
});

const CHRISTMAS_LIGHT_COLORS = ['#fbbf24', '#ef4444', '#22c55e', '#fef08a', '#f87171'];

const christmasLights = computed<GlowingOrb[]>(() => {
  if (activeEffect.value !== 'christmas') return [];
  const count = isOverlay.value ? 8 : 18;
  return Array.from({ length: count }, (_, i) => {
    const left = ((i + 0.5) * (100 / count) + (seeded(i, 81) - 0.5) * 3).toFixed(2);
    const top = (isOverlay.value
      ? 1.5 + seeded(i, 82) * 7
      : 3 + seeded(i, 82) * 34
    ).toFixed(2);
    const size = isOverlay.value
      ? Math.round(7 + seeded(i, 83) * 6)
      : Math.round(10 + seeded(i, 83) * 12);
    const duration = (2.4 + seeded(i, 84) * 2.8).toFixed(2);
    const delay = (-seeded(i, 85) * 4).toFixed(2);
    const color = CHRISTMAS_LIGHT_COLORS[i % CHRISTMAS_LIGHT_COLORS.length];

    return {
      id: i,
      style: {
        left: `${left}%`,
        top: `${top}%`,
        width: `${size}px`,
        height: `${size}px`,
        background: `radial-gradient(circle, ${color} 0%, transparent 72%)`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        opacity: isOverlay.value ? '0.45' : '0.75'
      }
    };
  });
});

interface BatSprite {
  id: number;
  reverse: boolean;
  width: number;
  style: Record<string, string>;
  flapStyle: Record<string, string>;
}

const halloweenBats = computed<BatSprite[]>(() => {
  if (activeEffect.value !== 'halloween') return [];
  const count = isOverlay.value ? 3 : 6;
  return Array.from({ length: count }, (_, i) => {
    const reverse = i % 2 === 1;
    const top = (6 + seeded(i, 91) * (isOverlay.value ? 22 : 34)).toFixed(2);
    const duration = (15 + seeded(i, 92) * 12).toFixed(2);
    const delay = (-seeded(i, 93) * Number(duration)).toFixed(2);
    const width = Math.round(isOverlay.value ? 22 + seeded(i, 94) * 12 : 26 + seeded(i, 94) * 20);
    const bob = Math.round(14 + seeded(i, 95) * 22);
    const opacity = isOverlay.value ? 0.34 : 0.72;

    return {
      id: i,
      reverse,
      width,
      style: {
        top: `${top}%`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        '--bat-bob': `${bob}px`,
        '--bat-opacity': String(opacity)
      },
      flapStyle: {
        animationDuration: `${(0.42 + seeded(i, 96) * 0.22).toFixed(2)}s`
      }
    };
  });
});

const halloweenEmbers = computed<GlowingOrb[]>(() => {
  if (activeEffect.value !== 'halloween') return [];
  const count = isOverlay.value ? 5 : 14;
  return Array.from({ length: count }, (_, i) => {
    const left = (seeded(i, 101) * 94 + 3).toFixed(2);
    const bottom = (2 + seeded(i, 102) * 24).toFixed(2);
    const size = Math.round(3 + seeded(i, 103) * 4);
    const duration = (7 + seeded(i, 104) * 6).toFixed(2);
    const delay = (-seeded(i, 105) * 9).toFixed(2);
    const driftX = ((seeded(i, 106) - 0.5) * 48).toFixed(1);

    return {
      id: i,
      style: {
        left: `${left}%`,
        bottom: `${bottom}%`,
        width: `${size}px`,
        height: `${size}px`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        '--ex': `${driftX}px`,
        '--e-opacity': isOverlay.value ? '0.32' : '0.72'
      }
    };
  });
});
</script>

<template>
  <div
    v-if="activeEffect !== 'none'"
    aria-hidden="true"
    class="ambient-layer pointer-events-none select-none overflow-hidden"
  >
    <!-- Vinter & Jul: Dalende snefnug -->
    <template v-if="activeEffect === 'snow' || activeEffect === 'christmas'">
      <span
        v-for="p in snowParticles"
        :key="`snow-${layer}-${p.id}`"
        class="ambient-fall-wrapper"
        :style="p.style"
      >
        <span class="ambient-sway-inner" :style="p.innerStyle">
          <svg
            v-if="p.isCrystal"
            viewBox="0 0 24 24"
            fill="none"
            stroke="rgba(224, 242, 254, 0.92)"
            stroke-width="1.6"
            stroke-linecap="round"
            class="w-full h-full drop-shadow-[0_0_4px_rgba(186,230,253,0.55)]"
          >
            <path d="M12 2v20M4.93 7l14.14 10M19.07 7L4.93 17" />
            <path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5" />
          </svg>
          <span
            v-else
            class="block w-full h-full rounded-full bg-sky-50/90 shadow-[0_0_6px_rgba(224,242,254,0.7)]"
          ></span>
        </span>
      </span>
    </template>

    <!-- Jul: Funklende lyskæde-bokeh -->
    <template v-if="activeEffect === 'christmas'">
      <span
        v-for="light in christmasLights"
        :key="`xmas-light-${layer}-${light.id}`"
        class="ambient-twinkle-orb"
        :style="light.style"
      ></span>
    </template>

    <!-- Efterår: Dalende efterårsblade -->
    <template v-if="activeEffect === 'leaves'">
      <span
        v-for="leaf in leafParticles"
        :key="`leaf-${layer}-${leaf.id}`"
        class="ambient-fall-wrapper"
        :style="leaf.style"
      >
        <span class="ambient-sway-inner" :style="leaf.innerStyle">
          <svg
            viewBox="0 0 24 24"
            :fill="leaf.color"
            class="w-full h-full drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]"
          >
            <path
              d="M12 2c-.7 2.4-2.1 3.9-4.1 4.4.4 1.2.1 2.2-.8 2.8-1.9-.6-3.5-.3-5.1.8 1.5 1.4 2.4 2.9 2.3 4.8 1.2.3 2 1.1 2.1 2.2-.9.8-1.8 1.4-2.9 1.7 1.8 1 3.7 1.1 5.6.3.6.7 1.4 1.1 2.2 1.2V22h1.4v-1.8c.8-.1 1.6-.5 2.2-1.2 1.9.8 3.8.7 5.6-.3-1.1-.3-2-.9-2.9-1.7.1-1.1.9-1.9 2.1-2.2-.1-1.9.8-3.4 2.3-4.8-1.6-1.1-3.2-1.4-5.1-.8-.9-.6-1.2-1.6-.8-2.8C14.1 5.9 12.7 4.4 12 2z"
            />
          </svg>
        </span>
      </span>
    </template>

    <!-- Forår: Kirsebærblomst-kronblade -->
    <template v-if="activeEffect === 'petals'">
      <span
        v-for="petal in petalParticles"
        :key="`petal-${layer}-${petal.id}`"
        class="ambient-fall-wrapper"
        :style="petal.style"
      >
        <span class="ambient-sway-inner" :style="petal.innerStyle">
          <svg
            viewBox="0 0 20 20"
            :fill="petal.color"
            class="w-full h-full drop-shadow-[0_0_5px_rgba(244,114,182,0.45)]"
          >
            <path d="M10 1.5C6.4 4.2 4.5 7.9 5.3 11.7c.6 2.9 2.8 5.2 4.7 6.8 1.9-1.6 4.1-3.9 4.7-6.8.8-3.8-1.1-7.5-4.7-10.2z" />
          </svg>
        </span>
      </span>
    </template>

    <!-- Sommer: Svævende ildfluer -->
    <template v-if="activeEffect === 'fireflies'">
      <span
        v-for="orb in fireflyParticles"
        :key="`firefly-${layer}-${orb.id}`"
        class="ambient-firefly"
        :style="orb.style"
      ></span>
    </template>

    <!-- Halloween: Flagermus, tåge og gløder -->
    <template v-if="activeEffect === 'halloween'">
      <div v-if="!isOverlay" class="ambient-mist ambient-mist-a"></div>
      <div v-if="!isOverlay" class="ambient-mist ambient-mist-b"></div>

      <span
        v-for="bat in halloweenBats"
        :key="`bat-${layer}-${bat.id}`"
        class="ambient-bat"
        :class="bat.reverse ? 'ambient-bat-left' : 'ambient-bat-right'"
        :style="bat.style"
      >
        <svg
          :width="bat.width"
          :height="Math.round(bat.width * 0.44)"
          viewBox="0 0 64 28"
          fill="rgba(10, 6, 18, 0.92)"
          class="ambient-bat-wings drop-shadow-[0_0_6px_rgba(251,146,60,0.28)]"
          :style="bat.flapStyle"
        >
          <path
            d="M32 14c-2-5-6-8-12-9-5 4-11 4-18 1 4 4 6 8 5 13 4-2 8-1 11 2 3-2 7-2 10 0 1 2 3 4 4 5 1-1 3-3 4-5 3-2 7-2 10 0 3-3 7-4 11-2-1-5 1-9 5-13-7 3-13 3-18-1-6 1-10 4-12 9z"
          />
          <circle cx="30" cy="11" r="0.9" fill="#fb923c" />
          <circle cx="34" cy="11" r="0.9" fill="#fb923c" />
        </svg>
      </span>

      <span
        v-for="ember in halloweenEmbers"
        :key="`ember-${layer}-${ember.id}`"
        class="ambient-ember"
        :style="ember.style"
      ></span>
    </template>
  </div>
</template>

<style scoped>
.ambient-fall-wrapper {
  position: absolute;
  top: -10vh;
  will-change: transform, opacity;
  animation-name: ambient-fall-y;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
}

.ambient-sway-inner {
  display: block;
  will-change: transform;
  animation-name: ambient-sway;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
}

@keyframes ambient-fall-y {
  0% {
    transform: translate3d(0, -10vh, 0);
    opacity: 0;
  }
  8% {
    opacity: var(--p-opacity, 0.65);
  }
  88% {
    opacity: var(--p-opacity, 0.65);
  }
  100% {
    transform: translate3d(var(--dx, 28px), 116vh, 0);
    opacity: 0;
  }
}

@keyframes ambient-sway {
  0%,
  100% {
    transform: translate3d(0, 0, 0) rotate(var(--r0, 0deg));
  }
  50% {
    transform: translate3d(var(--sway, 20px), 0, 0) rotate(var(--r1, 140deg));
  }
}

.ambient-firefly {
  position: absolute;
  border-radius: 9999px;
  background: radial-gradient(circle, #fef08a 0%, #f59e0b 45%, transparent 75%);
  box-shadow: 0 0 12px rgba(251, 191, 36, 0.65);
  will-change: transform, opacity;
  animation-name: ambient-firefly-drift;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
}

@keyframes ambient-firefly-drift {
  0%,
  100% {
    transform: translate3d(0, 0, 0) scale(0.75);
    opacity: 0.12;
  }
  35% {
    opacity: var(--f-opacity, 0.78);
  }
  50% {
    transform: translate3d(var(--fx, 24px), var(--fy, -32px), 0) scale(1.15);
    opacity: var(--f-opacity, 0.85);
  }
  75% {
    opacity: 0.25;
  }
}

.ambient-twinkle-orb {
  position: absolute;
  border-radius: 9999px;
  filter: blur(1px);
  will-change: transform, opacity;
  animation-name: ambient-twinkle;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
}

@keyframes ambient-twinkle {
  0%,
  100% {
    transform: scale(0.8);
    opacity: 0.24;
  }
  50% {
    transform: scale(1.22);
    opacity: 0.92;
  }
}

.ambient-bat {
  position: absolute;
  will-change: transform, opacity;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
}

.ambient-bat-right {
  left: -12vw;
  animation-name: ambient-bat-glide-right;
}

.ambient-bat-left {
  right: -12vw;
  animation-name: ambient-bat-glide-left;
}

.ambient-bat-wings {
  transform-origin: center;
  animation-name: ambient-bat-flap;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
}

@keyframes ambient-bat-glide-right {
  0% {
    transform: translate3d(0, 0, 0);
    opacity: 0;
  }
  8% {
    opacity: var(--bat-opacity, 0.72);
  }
  50% {
    transform: translate3d(62vw, calc(var(--bat-bob, 18px) * -1), 0);
    opacity: var(--bat-opacity, 0.72);
  }
  92% {
    opacity: var(--bat-opacity, 0.72);
  }
  100% {
    transform: translate3d(124vw, 8px, 0);
    opacity: 0;
  }
}

@keyframes ambient-bat-glide-left {
  0% {
    transform: translate3d(0, 0, 0) scaleX(-1);
    opacity: 0;
  }
  8% {
    opacity: var(--bat-opacity, 0.72);
  }
  50% {
    transform: translate3d(-62vw, var(--bat-bob, 18px), 0) scaleX(-1);
    opacity: var(--bat-opacity, 0.72);
  }
  92% {
    opacity: var(--bat-opacity, 0.72);
  }
  100% {
    transform: translate3d(-124vw, -8px, 0) scaleX(-1);
    opacity: 0;
  }
}

@keyframes ambient-bat-flap {
  0%,
  100% {
    transform: scaleY(1);
  }
  50% {
    transform: scaleY(0.55);
  }
}

.ambient-mist {
  position: absolute;
  bottom: -6vh;
  width: 140vw;
  height: 28vh;
  border-radius: 50%;
  background: radial-gradient(
    ellipse at center,
    rgba(139, 92, 246, 0.14) 0%,
    rgba(76, 29, 149, 0.08) 45%,
    transparent 75%
  );
  filter: blur(22px);
  will-change: transform, opacity;
  animation: ambient-mist-drift 28s ease-in-out infinite;
}

.ambient-mist-a {
  left: -20vw;
}

.ambient-mist-b {
  right: -25vw;
  animation-delay: -14s;
  background: radial-gradient(
    ellipse at center,
    rgba(249, 115, 22, 0.09) 0%,
    rgba(88, 28, 135, 0.08) 50%,
    transparent 75%
  );
}

@keyframes ambient-mist-drift {
  0%,
  100% {
    transform: translate3d(-4vw, 0, 0);
    opacity: 0.45;
  }
  50% {
    transform: translate3d(6vw, -12px, 0);
    opacity: 0.75;
  }
}

.ambient-ember {
  position: absolute;
  border-radius: 9999px;
  background: radial-gradient(circle, #fdba74 0%, #ea580c 55%, transparent 80%);
  box-shadow: 0 0 8px rgba(249, 115, 22, 0.65);
  will-change: transform, opacity;
  animation-name: ambient-ember-rise;
  animation-timing-function: ease-out;
  animation-iteration-count: infinite;
}

@keyframes ambient-ember-rise {
  0% {
    transform: translate3d(0, 0, 0) scale(0.8);
    opacity: 0;
  }
  20% {
    opacity: var(--e-opacity, 0.72);
  }
  100% {
    transform: translate3d(var(--ex, 16px), -45vh, 0) scale(0.3);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ambient-layer {
    display: none !important;
  }
}
</style>
