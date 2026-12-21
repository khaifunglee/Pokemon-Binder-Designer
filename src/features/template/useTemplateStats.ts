import { loadTemplateStats, type TemplateStatsData } from '../../db/templateStatsService';
import { usePricedData, type PricedDataView } from '../prices/usePricedData';

export type TemplateStatsView = PricedDataView<TemplateStatsData>;

function templatePriceTargets(data: TemplateStatsData): string[] {
  return data.priceTargets;
}

/** Template stats from SQLite at once, then a live price refresh for the missing pockets. */
export function useTemplateStats(binderId: string): TemplateStatsView {
  return usePricedData(binderId, loadTemplateStats, templatePriceTargets, '[template]');
}
