import type { ServerClock } from "@courier/domain";
import { toServerClock } from "@courier/domain";
import { ApiError, type CourierClient } from "./client.js";

export {
  ADDRESS_GONE,
  type Address,
  type AddressDraft,
  type ArrivalContact,
  deleteAddress,
  fetchAddresses,
  saveAddress,
  setDefaultAddress,
} from "./addresses.js";
export {
  type AppStateSource,
  onSignedOut,
  refreshWhileActive,
  type SignOutReason,
  withRefusedNotice,
} from "./app-session.js";
export {
  deleteCategory,
  deleteProduct,
  fetchCatalog,
  fetchDispatcherCatalog,
  reorderCategories,
  saveCategory,
  saveProduct,
  setCategoryProducts,
  setProductAvailable,
} from "./catalog.js";
export {
  type AsyncStorage,
  createChunkedStorage,
  type KeyValueStore,
} from "./chunked-storage.js";
export {
  ApiError,
  type CourierClient,
  type CourierClientOptions,
  createCourierClient,
  isAccountRefusal,
  NETWORK_FAILURE,
} from "./client.js";
export {
  type ConsoleAccess,
  type ConsoleCredentials,
  type Dispatcher,
  resumeConsoleSession,
  signInToConsole,
  signOutOfConsole,
} from "./console-access.js";
export {
  type CustomerAccess,
  type CustomerAccount,
  type CustomerCredentials,
  type CustomerSignUp,
  EMAIL_CONFIRMATION_REQUIRED,
  INVALID_EMAIL,
  resumeCustomerSession,
  signInAsCustomer,
  signOutAsCustomer,
  signUpAsCustomer,
  updateAccountPhone,
} from "./customer-access.js";
export {
  acceptDriverInvite,
  type Driver,
  type DriverAccess,
  type DriverCredentials,
  type DriverInvite,
  resumeDriverSession,
  signInAsDriver,
  signOutAsDriver,
} from "./driver-access.js";
export {
  type DispatcherDriver,
  type DriverInvitation,
  deactivateDriver,
  fetchDrivers,
  inviteDriver,
} from "./drivers.js";
export {
  type DeliveryAddress,
  type DeliveryStatus,
  fetchOrder,
  type Order,
  type OrderLine,
  type OrderLinePrice,
  type OrderSubmission,
  type PrepStatus,
  type SubmitFailure,
  type SubmitResult,
  type SubmittedLine,
  submitOrder,
} from "./orders.js";
export { INVALID_ACCOUNT_PHONE } from "./phone-rules.js";
export {
  type ProductPhotoFiles,
  type ProductPhotoUrls,
  productPhotoUrls,
  removeProductPhoto,
  uploadProductPhoto,
} from "./product-photos.js";
export {
  addShopClosure,
  fetchShopSettings,
  removeShopClosure,
  replaceQrPhImage,
  saveShopSettings,
  setOrderingDay,
  signShopImage,
} from "./shop-settings.js";

const SERVER_CLOCK = "server_clock";

export async function fetchServerClock(client: CourierClient): Promise<ServerClock> {
  const { data, error } = await client.rpc(SERVER_CLOCK);

  if (error) throw new ApiError(SERVER_CLOCK, error);

  const row = data?.[0];
  if (!row) throw new ApiError(SERVER_CLOCK, { message: "the server returned no clock" });

  return toServerClock(row);
}
