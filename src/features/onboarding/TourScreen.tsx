import { useNavigation } from '@react-navigation/native';

import { TourPager } from './TourPager';

/** The tour replayed from Settings: no download footer, Done and Skip go back. */
export function TourScreen() {
  const navigation = useNavigation();
  return <TourPager onClose={navigation.goBack} />;
}
