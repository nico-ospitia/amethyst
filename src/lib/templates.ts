import { msg } from './i18n'

/**
 * The library of routines: 3 places × 5 focuses × 3 levels. They're never changed: using one makes a copy
 * (plan.ts). Only exercises of the app, and only with each place's equipment (tests/templates.test.ts).
 *
 * How they're made:
 * - Each one covers its movements (legs: squat, hip hinge, one leg at a time, knee curl, calves), and in two or
 *   three sessions a week its main muscles get about 10 sets or more. None gets over 12 in a session, counting ½
 *   for the ones that only help: past that, more sets add little.
 * - What asks for the most goes first: jumps, heavy work with many joints, and small muscles last.
 * - Level 1: easy to learn, 2 or 3 sets of 8 to 15, about a minute of rest. Level 2: free weights or harder
 *   variants, 3 sets, 6 to 12 reps in the main ones. Level 3: heavy sets of 3 to 8 with up to 3 minutes of rest,
 *   more sets, and small muscles in supersets, which save time.
 * - Without equipment what goes up is not the weight but how hard the variant is.
 *
 * After these pages, which the app doesn't link (the owner's decision):
 * - How to progress: https://pubmed.ncbi.nlm.nih.gov/19204579/ (ACSM, 2009),
 *   https://acsm.org/resistance-training-guidelines-update-2026/
 * - How many reps: https://pmc.ncbi.nlm.nih.gov/articles/PMC7927075/
 * - How many sets: https://sportrxiv.org/index.php/server/preprint/view/537, https://pubmed.ncbi.nlm.nih.gov/28755103/
 * - The order of the exercises: https://pubmed.ncbi.nlm.nih.gov/32077380/
 * - The rest between sets: https://pubmed.ncbi.nlm.nih.gov/39205815/
 * - How close to failure: https://pubmed.ncbi.nlm.nih.gov/36334240/
 * - Harder and easier push-ups: https://pubmed.ncbi.nlm.nih.gov/25419894/
 * - Core exercises: https://pmc.ncbi.nlm.nih.gov/articles/PMC7345922/
 * - Rows under a table: https://loadmuscle.com/exercises/inverted-row-under-table
 */
export const PLACES = ['home', 'basic', 'gym'] as const
export const FOCUSES = ['legs', 'push', 'pull', 'full', 'core'] as const
export const LEVELS = [1, 2, 3] as const
export type Place = (typeof PLACES)[number]
export type Focus = (typeof FOCUSES)[number]
export type Level = (typeof LEVELS)[number]

/**
 * An exercise: its id, sets, goal, seconds of rest and a note. The goal is reps ("8-12"), seconds ("20-40s") or
 * metres ("20-30m"), and "/side" when it's for each side.
 */
export type Line = [ex: string, sets: number, goal: string, rest: number, note?: string]

export interface Template {
  /** place-focus-level */
  id: string
  place: Place
  focus: Focus
  level: Level
  /** in order; the ones in a list of their own are a superset */
  lines: (Line | Line[])[]
}

const CHAIR = msg("Put the chair against a wall, so that it doesn't slide.")

const PLANS: Record<Place, Record<Focus, [Template['lines'], Template['lines'], Template['lines']]>> = {
  // ------------------------------------------------------------------ at home, with nothing but what's in the house
  home: {
    legs: [
      [
        ['AIR_SQUAT', 3, '10-15', 60],
        ['STATIC_LUNGE', 2, '8-10/side', 60],
        ['GLUTE_BRIDGE', 3, '12-15', 60],
        ['SIDE_LYING_LEG_RAISE', 2, '12-15/side', 45],
        ['DOUBLE_LEG_CALF_RAISE_ON_STEP', 2, '15-20', 45],
      ],
      [
        ['REAR_LEG_RAISED_LUNGE', 3, '8-12/side', 90, CHAIR],
        ['SLIDING_LEG_CURL', 3, '6-12', 90],
        ['WALKING_LUNGE', 3, '10-12/side', 75],
        ['SINGLE_LEG_GLUTE_BRIDGE', 2, '10-15/side', 60],
        ['LATERAL_LUNGE', 2, '8-10/side', 60],
        ['SINGLE_LEG_STANDING_CALF_RAISE', 3, '10-15/side', 45],
      ],
      [
        ['BODY_WEIGHT_JUMP_SQUAT', 3, '5-8', 90],
        ['PISTOL_SQUAT', 3, '4-8/side', 120, msg('Hold on to a door frame until you can do it on your own.')],
        ['NORDIC_CURL', 3, '4-8', 120, msg('Feet under a sofa. Lower yourself as slowly as you can and push up with your hands if you need to.')],
        ['COSSACK_SQUAT', 2, '6-10/side', 75],
        ['SINGLE_LEG_GLUTE_BRIDGE_ABDUCTION', 2, '10-15/side', 60],
        [
          ['BENT_KNEE_CALF_RAISE', 3, '12-20/side', 0],
          ['POGO_JUMPS', 3, '20-30', 75],
        ],
      ],
    ],
    push: [
      [
        ['INCLINE_PUSH_UP', 3, '8-12', 75, msg('Hands on a table or a sofa: the higher they are, the easier it is.')],
        ['MODIFIED_PUSH_UP', 2, '6-10', 75],
        ['MODIFIED_SHOULDER_FOCUSED_PRESS_UP', 2, '6-10', 75],
        ['FLOOR_TRICEPS_DIP', 2, '8-12', 60],
        ['MODIFIED_PRESS_UP_POSITION_SHOULDER_TAP', 2, '8-10/side', 45],
      ],
      [
        ['PUSH_UP_GENERIC', 4, '8-15', 90],
        ['PIKE_PUSH_UP', 3, '6-12', 90],
        ['DIAMOND_PUSH_UP', 3, '6-12', 90],
        ['CHAIR_DIPS', 2, '8-15', 75, CHAIR],
        ['SERRATUS_SHRUG', 2, '12-15', 45],
      ],
      [
        ['CLAP_PUSH_UPS', 3, '4-6', 120],
        ['HANDSTAND_PUSH_UP', 3, '3-8', 150, msg('Too hard? Feet on a chair, hips high and your head down between your hands.')],
        ['ARCHER_PUSH_UP', 3, '4-8/side', 120],
        ['DECLINE_PUSH_UP', 2, '8-15', 90, msg('The higher your feet, the harder it is.')],
        ['f:Body-Up', 3, '8-12', 75],
        ['WALL_WALK', 2, '20-40s', 60],
      ],
    ],
    pull: [
      [
        ['INVERTED_ROW', 3, '6-10', 90, msg("Under a sturdy table, hands on its edge and knees bent. First check that it doesn't move or tip over.")],
        ['FLOOR_T_RAISE', 2, '6-8', 60],
        ['SUPERMAN', 2, '8-12', 60],
        ['WALL_SLIDE', 2, '10-12', 45],
        ['BIRD_DOG', 2, '8-10/side', 45],
      ],
      [
        ['INVERTED_ROW', 4, '8-12', 90, msg("Under a sturdy table, hands on its edge and legs straight. First check that it doesn't move or tip over.")],
        ['FLOOR_Y_RAISE', 3, '6-8', 60],
        ['REVERSE_PLANK', 3, '6-8', 60, msg('Hold each one for 5 seconds.')],
        ['SCAPULAR_RETRACTION', 2, '12-15', 45],
        ['SWIMMING', 3, '20-30', 45],
      ],
      [
        ['INVERTED_ROW', 5, '6-10', 120, msg("Under a sturdy table, hands on its edge and feet on a chair. First check that it doesn't move or tip over. Stay up for 2 seconds.")],
        ['SINGLE_LEG_BODYWEIGHT_ROMANIAN_DEADLIFTS', 3, '10-15/side', 60],
        [
          ['FLOOR_Y_RAISE', 2, '6-8', 0],
          ['FLOOR_T_RAISE', 2, '6-8', 0],
          ['FLOOR_I_RAISE', 2, '6-8', 75],
        ],
        ['BACK_EXTENSION_WITH_OPPOSITE_ARM_AND_LEG_REACH', 3, '12-15/side', 60],
      ],
    ],
    full: [
      [
        ['AIR_SQUAT', 3, '10-15', 60],
        ['INCLINE_PUSH_UP', 3, '8-12', 75, msg('Hands on a table or a sofa: the higher they are, the easier it is.')],
        ['GLUTE_BRIDGE', 3, '12-15', 60],
        ['INVERTED_ROW', 3, '6-10', 90, msg("Under a sturdy table, hands on its edge and knees bent. First check that it doesn't move or tip over.")],
        ['DEADBUG', 2, '6-10/side', 45],
      ],
      [
        ['STEP_UP_AND_KNEE_DRIVE', 3, '8-12/side', 75, msg("On a stair, or on something low that doesn't move.")],
        ['PUSH_UP_GENERIC', 3, '8-15', 90],
        ['INVERTED_ROW', 3, '8-12', 90, msg("Under a sturdy table, hands on its edge and legs straight. First check that it doesn't move or tip over.")],
        ['SINGLE_LEG_GLUTE_BRIDGE', 3, '10-15/side', 60],
        ['PIKE_PUSH_UP', 2, '6-10', 75],
        ['MOUNTAIN_CLIMBER', 3, '20-30s', 45],
      ],
      [
        ['ALTERNATING_JUMP_LUNGE', 3, '5-6/side', 90],
        ['SHOULDER_FOCUSED_PRESS_UP', 3, '6-10', 90, CHAIR],
        ['SKATER_LUNGE', 3, '6-10/side', 90],
        ['INVERTED_ROW', 4, '6-10', 120, msg("Under a sturdy table, hands on its edge and feet on a chair. First check that it doesn't move or tip over. Stay up for 2 seconds.")],
        ['GLUTE_BRIDGE_HAM_WALKOUT', 3, '6-10', 75],
        ['f:Push-Up_Wide', 2, '10-20', 75],
        ['BURPEE', 2, '8-12', 75],
      ],
    ],
    core: [
      [
        ['DEADBUG', 2, '6-10/side', 45],
        ['PLANK_GENERIC', 2, '20-30s', 45],
        ['BIRD_DOG', 2, '6-10/side', 45],
        ['SIDE_PLANK', 2, '15-20s/side', 45, msg('Rest your knees on the floor if you need to.')],
        ['HEEL_TAPS', 2, '10-12/side', 45],
      ],
      [
        ['REVERSE_CRUNCH', 3, '10-15', 60],
        ['PLANK_SHOULDER_TAP', 3, '8-12/side', 60],
        ['SIDE_PLANK_HIP_FLEXION', 2, '8-12/side', 45],
        ['BICYCLE_CRUNCH', 3, '10-15/side', 45],
        ['SUPERMAN', 2, '10-15', 45],
      ],
      [
        ['DRAGON_FLAG', 3, '3-6', 120, msg('Holding on to a sofa or a bed. Too hard? Only lower yourself, slowly, or bend your knees.')],
        ['V_UP', 3, '8-12', 75],
        ['SL_COPENHAGEN_PLANK', 3, '20-30s/side', 60],
        ['SIDE_PLANK_LEG_RAISE', 3, '20-30s/side', 60],
        ['BEAR_CRAWL', 3, '30-40s', 60],
        ['BACK_EXTENSION_WITH_OPPOSITE_ARM_AND_LEG_REACH', 2, '12-15/side', 45],
      ],
    ],
  },
  // ------------------------------------------------------------------ dumbbells, a barbell, a bench and, from level 2, a rack and a bar to hang from
  basic: {
    legs: [
      [
        ['GOBLET_SQUAT', 3, '8-12', 90],
        ['DUMBBELL_ROMANIAN_DEADLIFTS', 3, '8-12', 90],
        ['DUMBBELL_SPLIT_SQUAT', 2, '8-10/side', 75],
        ['DUMBBELL_HIP_THRUST', 2, '10-15', 75],
        ['f:Standing_Dumbbell_Calf_Raise', 2, '12-15', 60],
      ],
      [
        ['BARBELL_SQUAT', 3, '6-10', 120],
        ['BARBELL_ROMANIAN_DEADLIFT', 3, '8-10', 120],
        ['DUMBBELL_REVERSE_LUNGE', 3, '8-12/side', 90],
        ['BARBELL_HIP_THRUST', 3, '8-12', 90],
        ['SINGLE_LEG_DUMBBELL_STANDING_CALF_RAISE', 3, '10-15/side', 60],
      ],
      [
        ['BARBELL_BACK_SQUAT', 4, '4-6', 180],
        ['BARBELL_STRAIGHT_LEG_DEADLIFT', 3, '6-8', 150],
        ['BARBELL_BULGARIAN_SPLIT_SQUAT', 3, '6-10/side', 120],
        ['NORDIC_CURL', 3, '4-8', 90, msg("Feet under a heavy barbell that can't roll. Lower yourself as slowly as you can and push up with your hands if you need to.")],
        ['SL_COPENHAGEN_PLANK', 2, '20-30s/side', 60],
        ['f:Standing_Barbell_Calf_Raise', 4, '10-15', 60],
      ],
    ],
    push: [
      [
        ['DUMBBELL_BENCH_PRESS', 3, '8-12', 90],
        ['SEATED_DUMBBELL_SHOULDER_PRESS', 3, '8-12', 90],
        ['DUMBBELL_FLYE', 2, '10-15', 60],
        ['LATERAL_RAISE_GENERIC', 2, '12-15', 60],
        ['OVERHEAD_DUMBBELL_TRICEPS_EXTENSION', 2, '10-15', 60],
      ],
      [
        ['BARBELL_BENCH_PRESS', 3, '6-10', 120],
        ['OVERHEAD_BARBELL_PRESS', 3, '6-10', 120],
        ['INCLINE_DUMBBELL_BENCH_PRESS', 3, '8-12', 90],
        ['SEATED_DUMBBELL_LATERAL_RAISE', 3, '12-15', 60],
        ['SKULL_CRUSHER', 3, '8-12', 75],
      ],
      [
        ['PAUSED_BENCH_PRESS', 4, '3-5', 180],
        ['BARBELL_PUSH_PRESS', 3, '4-6', 180],
        ['CLOSE_GRIP_BARBELL_BENCH_PRESS', 3, '6-8', 120],
        ['ARNOLD_PRESS', 2, '8-12', 90],
        [
          ['INCLINE_DUMBBELL_FLYE', 3, '10-15', 0],
          ['LATERAL_RAISE_GENERIC', 3, '12-20', 75],
        ],
        ['DUMBBELL_SKULLCRUSHER', 2, '10-15', 60],
      ],
    ],
    pull: [
      [
        ['DUMBBELL_ROW', 3, '8-12/side', 75],
        ['CHEST_SUPPORTED_ROW', 3, '10-12', 90],
        ['DUMBBELL_PULLOVER', 2, '10-12', 75],
        ['f:Seated_Bent-Over_Rear_Delt_Raise', 2, '12-15', 60],
        ['STANDING_DUMBBELL_BICEPS_CURL', 2, '10-15', 60],
      ],
      [
        ['BENT_OVER_BARBELL_ROW', 3, '6-10', 120],
        ['CLOSE_GRIP_CHIN_UP', 3, '5-8', 120, msg("Can't do 5 yet? Start from the top and lower yourself slowly.")],
        ['INCLINE_REVERSE_FLY', 3, '12-15', 60],
        ['BARBELL_SHRUG', 2, '10-12', 75],
        ['BARBELL_BICEPS_CURL', 3, '8-12', 75],
        ['DUMBBELL_HAMMER_CURL', 2, '10-15', 60],
      ],
      [
        ['BARBELL_DEADLIFT', 4, '3-5', 180],
        ['WEIGHTED_CHIN_UP', 4, '4-6', 180],
        ['MEADOWS_ROW', 3, '8-10/side', 90],
        [
          ['f:Dumbbell_Lying_Rear_Lateral_Raise', 3, '12-15', 0],
          ['INCLINE_DUMBBELL_BICEPS_CURL', 3, '8-12', 75],
        ],
        ['DUMBBELL_ZOTTMAN_CURL', 2, '10-12', 60],
      ],
    ],
    full: [
      [
        ['f:Dumbbell_Squat_To_A_Bench', 3, '8-12', 90],
        ['DUMBBELL_FLOOR_PRESS', 3, '8-12', 90],
        ['BENT_OVER_DUMBBELL_ROW', 3, '8-12', 90],
        ['f:Stiff-Legged_Dumbbell_Deadlift', 2, '10-12', 90],
        ['STANDING_DOUBLE_ARM_SHOULDER_PRESS', 2, '8-12', 75],
      ],
      [
        ['BARBELL_SQUAT', 3, '6-8', 120],
        ['BARBELL_BENCH_PRESS', 3, '6-8', 120],
        ['BARBELL_HIP_THRUST', 3, '8-12', 90],
        ['REVERSE_GRIP_BARBELL_ROW', 3, '8-10', 90],
        ['OVERHEAD_DUMBBELL_PRESS', 2, '8-12', 90],
        ['SUITCASE_CARRY', 2, '20-30m/side', 60],
      ],
      [
        ['CONVENTIONAL_DEADLIFTS', 3, '3-5', 180],
        ['INCLINE_BARBELL_BENCH_PRESS', 4, '5-8', 150],
        ['BARBELL_FRONT_SQUAT', 3, '5-8', 150],
        ['WEIGHTED_CHIN_UP', 4, '5-8', 150],
        ['DUMBBELL_PUSH_PRESS', 3, '6-8', 120],
        ['f:Barbell_Ab_Rollout_-_On_Knees', 3, '6-10', 75],
      ],
    ],
    core: [
      [
        ['CRUNCH_AND_PRESS', 2, '10-12', 60],
        ['SUITCASE_CARRY', 2, '20-30m/side', 60],
        ['f:Flat_Bench_Leg_Pull-In', 2, '8-12', 60],
        ['DUMBBELL_SIDE_BEND', 2, '10-15/side', 45],
        ['SUPERMAN', 2, '8-12', 45],
      ],
      [
        ['HANGING_KNEE_RAISE', 3, '8-12', 75],
        ['PLANK_PULL_THROUGH', 3, '6-10/side', 60],
        ['f:Jackknife_Sit-Up', 3, '10-15', 60],
        ['DUMBBELL_RUSSIAN_TWIST', 3, '10-15/side', 60],
        ['BACK_EXTENSION_WITH_OPPOSITE_ARM_AND_LEG_REACH', 2, '10-12/side', 45],
      ],
      [
        ['TOES_TO_BAR', 3, '5-10', 120],
        ['BARBELL_ROLLOUT', 3, '5-8', 90],
        ['f:Landmine_180s', 3, '8-10/side', 75],
        ['RENEGADE_ROW', 3, '6-8/side', 75],
        ['FARMERS_WALK', 3, '30-40m', 90],
        ['BARBELL_GOOD_MORNING', 2, '10-12', 75],
      ],
    ],
  },
  // ------------------------------------------------------------------ a gym, with its machines
  gym: {
    legs: [
      [
        ['LEG_PRESS', 3, '10-12', 90],
        ['MACHINE_LEG_CURL_SEATED', 3, '10-15', 75],
        ['MACHINE_LEG_EXTENSION', 2, '10-15', 60],
        ['MACHINE_HIP_ABDUCTION', 2, '12-15', 60],
        ['MACHINE_CALF_PRESS', 2, '12-15', 60],
      ],
      [
        ['MACHINE_HACK_SQUAT', 3, '8-10', 120],
        ['BARBELL_ROMANIAN_DEADLIFT', 3, '8-10', 120],
        ['MACHINE_SINGLE_LEG_PRESS', 3, '10-12/side', 90],
        ['f:Lying_Leg_Curls', 3, '10-12', 75],
        ['MACHINE_HIP_ADDUCTION', 2, '12-15', 60],
        ['STANDING_CALF_RAISE', 3, '10-15', 60],
      ],
      [
        ['BARBELL_BACK_SQUAT', 4, '4-6', 180],
        ['GLUTE_HAM_RAISE', 3, '6-10', 120],
        ['SMITH_MACHINE_LUNGE', 3, '8-10/side', 90],
        ['MACHINE_HIP_THRUST', 3, '8-10', 90],
        [
          ['MACHINE_LEG_EXTENSION', 3, '12-15', 0],
          ['MACHINE_LEG_CURL_SEATED', 3, '12-15', 75],
        ],
        ['SEATED_CALF_RAISE', 4, '12-20', 60],
      ],
    ],
    push: [
      [
        ['MACHINE_CHEST_PRESS', 3, '8-12', 90],
        ['MACHINE_SEATED_SHOULDER_PRESS', 3, '8-12', 90],
        ['PEC_DECK_BUTTERFLY', 2, '10-15', 60],
        ['f:Cable_Seated_Lateral_Raise', 2, '12-15', 60],
        ['TRICEPS_PRESSDOWN', 2, '10-15', 60],
      ],
      [
        ['INCLINE_DUMBBELL_BENCH_PRESS', 3, '8-10', 120],
        ['SEATED_DUMBBELL_SHOULDER_PRESS', 3, '8-10', 120],
        ['MACHINE_ISOLATERAL_CHEST_PRESS', 3, '8-12', 90],
        ['CABLE_LATERAL_RAISE', 3, '12-15/side', 60],
        ['CABLE_CROSSOVER', 2, '12-15', 60],
        ['CABLE_OVERHEAD_TRICEPS_EXTENSION', 3, '10-15', 60],
      ],
      [
        ['BARBELL_BENCH_PRESS', 4, '3-5', 180],
        ['WEIGHTED_CHEST_DIP', 3, '6-8', 150],
        ['STANDING_BARBELL_PRESS', 3, '5-8', 150],
        ['SEATED_DUMBBELL_LATERAL_RAISE', 3, '12-20', 60],
        [
          ['LOW_CABLE_FLY_CROSSOVERS', 3, '12-15', 0],
          ['CABLE_TRICEPS_PUSHDOWN', 3, '10-15', 75],
        ],
      ],
    ],
    pull: [
      [
        ['LAT_PULLDOWN', 3, '8-12', 90],
        ['MACHINE_SEATED_ROW', 3, '8-12', 90],
        ['MACHINE_REAR_DELT_REVERSE_FLY', 2, '12-15', 60],
        ['BACK_EXTENSION', 2, '8-12', 60],
        ['MACHINE_BICEP_CURL', 2, '10-15', 60],
      ],
      [
        ['MACHINE_ASSISTED_PULL_UP', 3, '6-10', 120],
        ['SEATED_CABLE_ROW', 3, '8-12', 90],
        ['SINGLE_ARM_LAT_PULLDOWN', 3, '10-12/side', 75],
        ['FACE_PULL', 3, '12-15', 60],
        ['EZ_BAR_PREACHER_CURL', 3, '8-12', 75],
        ['CABLE_HAMMER_CURL', 2, '10-15', 60],
      ],
      [
        ['f:Weighted_Pull_Ups', 4, '4-6', 180],
        ['T_BAR_ROW', 4, '6-8', 150],
        ['MACHINE_ISOLATERAL_HIGH_ROW', 3, '8-12', 90],
        ['CABLE_REAR_DELT_FLY', 3, '12-20', 60],
        [
          ['BAYESIAN_CURL', 3, '8-12/side', 0],
          ['f:Cable_Shrugs', 3, '12-15', 75],
        ],
        ['ROPE_CABLE_CURL', 2, '12-15', 60],
      ],
    ],
    full: [
      [
        ['MACHINE_LEG_PRESS', 3, '10-12', 90],
        ['f:Machine_Bench_Press', 3, '8-12', 90],
        ['SEATED_CABLE_ROW', 3, '8-12', 90],
        ['f:Lying_Leg_Curls', 2, '10-15', 60],
        ['MACHINE_SEATED_SHOULDER_PRESS', 2, '8-12', 75],
        ['AB_CRUNCH_MACHINE', 2, '10-15', 45],
      ],
      [
        ['TRAP_BAR_DEADLIFT', 3, '6-8', 150],
        ['MACHINE_INCLINE_CHEST_PRESS', 3, '8-10', 90],
        ['NEUTRAL_GRIP_LAT_PULLDOWN', 3, '8-12', 90],
        ['MACHINE_SINGLE_LEG_PRESS', 3, '10-12/side', 90],
        ['f:Cable_Shoulder_Press', 2, '10-12', 75],
        ['CABLE_WOODCHOP', 2, '10-12/side', 60],
      ],
      [
        ['BARBELL_SQUAT', 4, '4-6', 180],
        ['BARBELL_BENCH_PRESS', 4, '4-6', 180],
        ['MACHINE_CHEST_SUPPORTED_ROW', 4, '6-8', 120],
        ['BARBELL_ROMANIAN_DEADLIFT', 3, '6-8', 150],
        [
          ['SEATED_DIP_MACHINE', 2, '8-12', 0],
          ['UNDERHAND_LAT_PULLDOWN', 2, '8-12', 90],
        ],
        ['HANGING_LEG_RAISE', 3, '8-12', 75],
      ],
    ],
    core: [
      [
        ['AB_CRUNCH_MACHINE', 2, '10-15', 60],
        ['PALLOF_PRESS', 2, '8-12/side', 45],
        ['a:Torso_Rotation_Machine', 2, '10-12/side', 60],
        ['MACHINE_BACK_EXTENSION', 2, '10-15', 60],
        ['PLANK_GENERIC', 2, '20-40s', 45],
      ],
      [
        ['LEG_RAISE_PARALLEL_BARS', 3, '8-12', 75],
        ['CABLE_CRUNCH', 3, '10-15', 60],
        ['CABLE_WOODCHOP', 3, '10-12/side', 60],
        ['BACK_EXTENSION', 2, '10-15', 60],
        ['CABLE_SIDE_BEND', 2, '12-15/side', 45],
      ],
      [
        ['HANGING_LEG_RAISE', 3, '6-12', 120],
        ['AB_WHEEL_ROLLOUT', 3, '6-12', 90],
        ['DOWN_TO_UP_CABLE_TWIST', 3, '8-12/side', 60],
        ['GHD_SIT_UP', 2, '8-12', 75],
        ['f:Pallof_Press_With_Rotation', 2, '8-10/side', 60],
        ['GHD_BACK_EXTENSIONS', 3, '10-15', 60],
      ],
    ],
  },
}

export const templateId = (place: Place, focus: Focus, level: Level) => `${place}-${focus}-${level}`

export const TEMPLATES: Template[] = PLACES.flatMap((place) =>
  FOCUSES.flatMap((focus) => LEVELS.map((level) => ({ id: templateId(place, focus, level), place, focus, level, lines: PLANS[place][focus][level - 1] }))),
)
const byId = new Map(TEMPLATES.map((t) => [t.id, t]))
export const templateOf = (id?: string): Template | undefined => (id ? byId.get(id) : undefined)
