import { configureStore } from "@reduxjs/toolkit";
import adminReducer from "./adminSlice";
import storefrontReducer from "./storefrontSlice";

export const store = configureStore({
  reducer: {
    storefront: storefrontReducer,
    admin: adminReducer
  }
});
