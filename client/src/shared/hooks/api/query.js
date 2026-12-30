import { useRef, useCallback, useEffect } from 'react';
import { isEqual } from 'lodash';

import api from 'shared/utils/api';
import useMergeState from 'shared/hooks/mergeState';
import useDeepCompareMemoize from 'shared/hooks/deepCompareMemoize';
import { queryCache } from './cache';

const useQuery = (url, propsVariables = {}, options = {}) => {
  const { lazy = false, cachePolicy = 'cache-first' } = options;

  const wasCalled = useRef(false);
  const propsVariablesMemoized = useDeepCompareMemoize(propsVariables);

  const isSleeping = lazy && !wasCalled.current;
  const cachedEntry =
    !wasCalled.current && cachePolicy !== 'no-cache' ? queryCache.get(url) : undefined;
  const isCacheAvailable = cachedEntry && isEqual(cachedEntry.apiVariables, propsVariables);
  const canUseCache = Boolean(isCacheAvailable);

  const [state, mergeState] = useMergeState({
    data: canUseCache ? cachedEntry.data : null,
    error: null,
    isLoading: !lazy && !canUseCache,
    variables: {},
  });

  const makeRequest = useCallback(
    (newVariables) => {
      const variables = { ...state.variables, ...(newVariables || {}) };
      const apiVariables = { ...propsVariablesMemoized, ...variables };

      const skipLoading = canUseCache && cachePolicy === 'cache-first';

      if (!skipLoading) {
        mergeState({ isLoading: true, variables });
      } else if (newVariables) {
        mergeState({ variables });
      }

      const requestGeneration = queryCache.getGeneration();

      api.get(url, apiVariables).then(
        (data) => {
          if (queryCache.getGeneration() !== requestGeneration) return;
          queryCache.set(url, { data, apiVariables }, requestGeneration);
          mergeState({ data, error: null, isLoading: false });
        },
        (error) => {
          if (queryCache.getGeneration() !== requestGeneration) return;
          mergeState({ error, data: null, isLoading: false });
        },
      );

      wasCalled.current = true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [propsVariablesMemoized],
  );

  useEffect(() => {
    if (isSleeping) return;
    if (canUseCache && cachePolicy === 'cache-only') return;

    makeRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [makeRequest]);

  const setLocalData = useCallback(
    (getUpdatedData) =>
      mergeState(({ data }) => {
        const updatedData = getUpdatedData(data);
        const existingEntry = queryCache.get(url);
        queryCache.set(url, {
          apiVariables: propsVariablesMemoized,
          ...(existingEntry || {}),
          data: updatedData,
        });
        return { data: updatedData };
      }),
    [mergeState, url, propsVariablesMemoized],
  );

  return [
    {
      ...state,
      variables: { ...propsVariablesMemoized, ...state.variables },
      setLocalData,
    },
    makeRequest,
  ];
};

export default useQuery;
