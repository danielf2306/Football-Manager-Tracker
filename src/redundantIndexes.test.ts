import { describe, it, expect } from 'vitest';
import { planRedundantIndexes, REDUNDANT_PG_INDEX_NAMES } from './redundantIndexes';

describe('planRedundantIndexes', () => {
  it('drops an extra index only when its constraint index exists', () => {
    const plan = planRedundantIndexes([
      'idx_mps_match_player', 'match_player_stats_match_id_player_id_key',
      'stadiums_name_city_idx', 'stadiums_name_city_key',
    ]);
    expect(plan.drop.sort()).toEqual(['idx_mps_match_player', 'stadiums_name_city_idx']);
    expect([...plan.skipCreate].sort()).toEqual(['idx_mps_match_player', 'stadiums_name_city_idx']);
  });

  it('keeps the extra index on an older database without the constraint', () => {
    const plan = planRedundantIndexes(['idx_mps_match_player', 'stadiums_name_city_idx']);
    expect(plan.drop).toEqual([]);
    expect(plan.skipCreate.size).toBe(0);
  });

  it('skips creating the extra index once only the constraint exists', () => {
    const plan = planRedundantIndexes(['match_player_stats_match_id_player_id_key']);
    expect(plan.drop).toEqual([]);
    expect([...plan.skipCreate]).toEqual(['idx_mps_match_player']);
  });

  it('lists every name it looks up', () => {
    expect(REDUNDANT_PG_INDEX_NAMES).toHaveLength(4);
  });
});
