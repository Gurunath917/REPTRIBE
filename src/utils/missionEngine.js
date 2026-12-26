import {
  BEGINNER_SAFETY_GUIDANCE,
  COMEBACK_SPARK_MISSION,
  EXERCISE_LIBRARY,
} from '../data/exerciseLibrary';

const MISSION_TITLES = {
  hostel: {
    low: 'Quiet Room Reset',
    normal: 'Quiet Hostel Flow',
    high: 'Silent Strength Set',
  },
  home: {
    low: 'Calm Home Unwind',
    normal: 'Living Room Rhythm',
    high: 'Home Energy Builder',
  },
  gym: {
    low: 'Easy Mat Mobility',
    normal: 'Balanced Gym Starter',
    high: 'Steady Tempo Session',
  },
  outdoors: {
    low: 'Fresh Air Reset',
    normal: 'Courtyard Flow',
    high: 'Open-Air Boost',
  },
};

function scoreExercise(ex, prefs) {
  let score = 0;

  // Hostel mode strongly prioritizes quiet, no-jumping, compact movements
  if (prefs.hostelMode) {
    if (ex.quiet) score += 20;
    else score -= 40;
    if (ex.noJumping) score += 15;
    else score -= 40;
    if (ex.compactSpace) score += 12;
    else score -= 18;
    if (ex.noEquipment) score += 10;
  }

  if (ex.locations.includes(prefs.location)) score += 14;
  if (ex.energy.includes(prefs.energy)) score += 12;
  if (ex.levels.includes(prefs.experience)) score += 10;

  // Gentle opener/cooldown bonuses are applied during sequencing
  if (prefs.energy === 'low' && (ex.focus === 'Mobility' || ex.focus === 'Breath' || ex.focus === 'Reset')) {
    score += 8;
  }
  if (prefs.energy === 'high' && (ex.focus === 'Lower Body' || ex.focus === 'Upper Body' || ex.focus === 'Core' || ex.focus === 'Cardio')) {
    score += 8;
  }

  return score;
}

function buildExplanation(prefs) {
  const minuteWord = `${prefs.durationMinutes}-minute`;
  const locationMap = {
    hostel: 'your hostel room',
    home: 'your space at home',
    gym: 'the gym floor',
    outdoors: 'an outdoor spot',
  };
  const energyPhrase = {
    low: 'gentle low-energy',
    normal: 'steady balanced',
    high: 'energizing',
  };

  if (prefs.hostelMode) {
    return `Selected because you have ${prefs.durationMinutes} minutes and want a quiet, zero-jump ${energyPhrase[prefs.energy]} session suited for ${locationMap[prefs.location]}.`;
  }

  return `Built for a ${minuteWord} ${energyPhrase[prefs.energy]} flow at ${prefs.experience} pace in ${locationMap[prefs.location]}.`;
}

/**
 * Strict safety-first exercise filter:
 * - Hostel mode: quiet, zero-jump, no-equipment, compact space only.
 * - Beginner level: beginner-rated, zero-jump, no-equipment, low-impact only.
 * - Low energy: zero-jump, low-impact only.
 * - Location: honors matching locations when at least 2 safe matches exist,
 *   never relaxing safety filters above.
 */
export function getSafeEligibleExercises(rawPrefs = {}) {
  const prefs = {
    energy: ['low', 'normal', 'high'].includes(rawPrefs.energy) ? rawPrefs.energy : 'low',
    location: ['hostel', 'home', 'gym', 'outdoors'].includes(rawPrefs.location)
      ? rawPrefs.location
      : 'hostel',
    experience: ['beginner', 'intermediate', 'experienced'].includes(rawPrefs.experience)
      ? rawPrefs.experience
      : 'beginner',
    hostelMode: typeof rawPrefs.hostelMode === 'boolean' ? rawPrefs.hostelMode : rawPrefs.location === 'hostel',
  };

  const safetyFiltered = EXERCISE_LIBRARY.filter((ex) => {
    if (prefs.hostelMode && !(ex.quiet && ex.noJumping && ex.noEquipment && ex.compactSpace)) {
      return false;
    }
    if (prefs.experience === 'beginner') {
      if (!ex.levels.includes('beginner') || !ex.noJumping || !ex.noEquipment || ex.impactLevel === 'moderate') {
        return false;
      }
    }
    if (prefs.energy === 'low') {
      if (!ex.noJumping || ex.impactLevel === 'moderate') {
        return false;
      }
    }
    return true;
  });

  const locationFiltered = safetyFiltered.filter((ex) => ex.locations.includes(prefs.location));
  return locationFiltered.length >= 2 ? locationFiltered : safetyFiltered;
}

/**
 * Deterministic rule-based mission recommendation engine.
 * Requires no external AI API and never makes medical claims.
 */
export function buildPersonalizedMission(rawPrefs = {}) {
  const prefs = {
    durationMinutes: [2, 5, 10, 20].includes(Number(rawPrefs.durationMinutes))
      ? Number(rawPrefs.durationMinutes)
      : 5,
    energy: ['low', 'normal', 'high'].includes(rawPrefs.energy) ? rawPrefs.energy : 'low',
    location: ['hostel', 'home', 'gym', 'outdoors'].includes(rawPrefs.location)
      ? rawPrefs.location
      : 'hostel',
    experience: ['beginner', 'intermediate', 'experienced'].includes(rawPrefs.experience)
      ? rawPrefs.experience
      : 'beginner',
    hostelMode: typeof rawPrefs.hostelMode === 'boolean' ? rawPrefs.hostelMode : rawPrefs.location === 'hostel',
  };

  const targetSeconds = prefs.durationMinutes * 60;
  const eligible = getSafeEligibleExercises(prefs);

  const ranked = [...eligible].sort((a, b) => {
    const diff = scoreExercise(b, prefs) - scoreExercise(a, prefs);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });

  const chosen = [];
  let accumulated = 0;
  let cycleIndex = 0;

  const restBetween = prefs.durationMinutes <= 2 ? 0 : prefs.energy === 'low' ? 10 : 12;
  const maxSteps = Math.max(24, Math.ceil(targetSeconds / 30));

  while (accumulated < targetSeconds && chosen.length < maxSteps) {
    const candidate = ranked[cycleIndex % ranked.length];
    cycleIndex += 1;

    // Avoid placing the exact same move consecutively if alternatives exist
    if (chosen.length > 0 && ranked.length > 1 && chosen[chosen.length - 1].baseId === candidate.id) {
      continue;
    }

    const remaining = targetSeconds - accumulated;
    const stepDuration =
      remaining <= 75
        ? remaining
        : Math.min(candidate.durationSec, remaining);

    chosen.push({
      id: `step-${chosen.length + 1}-${candidate.id}`,
      baseId: candidate.id,
      name: candidate.name,
      instruction: candidate.instruction,
      safetyCue: candidate.safetyCue || null,
      impactLevel: candidate.impactLevel || 'low',
      focus: candidate.focus,
      durationSec: Math.max(15, stepDuration),
      restAfterSec: restBetween,
    });

    accumulated += stepDuration;
    if (remaining <= 75) break;
  }

  // Ensure exact target sum if rounding/guards created any residual mismatch
  const currentSum = chosen.reduce((sum, s) => sum + s.durationSec, 0);
  const delta = targetSeconds - currentSum;
  if (chosen.length > 0 && delta !== 0) {
    const last = chosen[chosen.length - 1];
    if (last.durationSec + delta >= 15) {
      last.durationSec += delta;
    } else if (delta > 0) {
      last.durationSec += delta;
    }
  }

  // Last step has no trailing rest interval
  if (chosen.length > 0) {
    chosen[chosen.length - 1].restAfterSec = 0;
  }

  const totalSeconds = chosen.reduce((sum, s) => sum + s.durationSec, 0);
  const title = MISSION_TITLES[prefs.location]?.[prefs.energy] || 'Daily Rep Mission';

  const tags = [
    `${prefs.durationMinutes} min`,
    `${prefs.experience.charAt(0).toUpperCase() + prefs.experience.slice(1)}`,
    'No equipment',
  ];
  if (prefs.hostelMode) {
    tags.push('Hostel friendly');
  } else {
    tags.push(prefs.location.charAt(0).toUpperCase() + prefs.location.slice(1));
  }

  return {
    id: `custom-${prefs.location}-${prefs.energy}-${prefs.durationMinutes}-${prefs.hostelMode ? 'h' : 's'}`,
    title,
    durationMinutes: prefs.durationMinutes,
    totalSeconds,
    energy: prefs.energy,
    location: prefs.location,
    experience: prefs.experience,
    hostelMode: prefs.hostelMode,
    isComeback: false,
    tags,
    explanation: buildExplanation(prefs),
    safetyGuidance: BEGINNER_SAFETY_GUIDANCE,
    isLowImpact: chosen.every((s) => s.impactLevel !== 'moderate'),
    steps: chosen.map(({ baseId: _ignored, ...rest }) => rest),
  };
}

export function getComebackSparkMission() {
  return COMEBACK_SPARK_MISSION;
}
