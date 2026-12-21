export const setItemLocalStorage = (key: string, value: unknown, ttl? : number) => {
   const item = {
       value,
       expiry: ttl ? Date.now() + ttl : null
   };
   localStorage.setItem(key, JSON.stringify(item));
};

export const getItemLocalStorage = (key: string): unknown => {
   try {
       const item = localStorage.getItem(key);
       if (!item) return null;
       const { value, expiry } = JSON.parse(item);
       if (!expiry || Date.now() < expiry) {
           return value;
       }
       localStorage.removeItem(key);
   } catch {
       // Older or inaccessible cache entries must not block loading the saved diagram.
   }
   return null;
};

export const removeItemLocalStorage = (key: string): void => {
   localStorage.removeItem(key);
};
