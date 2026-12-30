import { queryCache } from 'shared/hooks/api/cache';

export const getStoredAuthToken = () => localStorage.getItem('authToken');

export const storeAuthToken = (token) => {
  if (localStorage.getItem('authToken') !== token) {
    queryCache.clear();
  }
  localStorage.setItem('authToken', token);
};

export const removeStoredAuthToken = () => {
  localStorage.removeItem('authToken');
  queryCache.clear();
};
