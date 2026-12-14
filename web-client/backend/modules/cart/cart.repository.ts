import { isSellableBatch } from "../products/product-stock";
import { supabaseServer } from "../../core/supabase";

type RelObj = Record<string, unknown> | Record<string, unknown>[] | null;

export type CartRow = {
  cart_id: string;
  user_id: string;
  store_id: string;
};

export type CartItemWithProductRow = {
  cart_item_id: string;
  cart_id: string;
  product_id: string;
  quantity: number;
  note: string | null;
  products: RelObj;
};

export type CartItemRow = {
  cart_item_id: string;
  quantity: number;
};

export class CartRepository {
  async findCartByUserId(
    userId: string,
    storeId: string,
  ): Promise<CartRow | null> {
    const { data, error } = await supabaseServer
      .from("carts")
      .select("cart_id,user_id,store_id,updated_at,created_at")
      .eq("user_id", userId)
      .eq("store_id", storeId)
      .order("updated_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("cart_id", { ascending: true })
      .limit(20);

    if (error) {
      throw new Error(error.message);
    }

    const carts = (data ?? []) as Array<
      CartRow & { updated_at?: string | null; created_at?: string | null }
    >;
    if (carts.length === 0) {
      return null;
    }
    if (carts.length === 1) {
      return {
        cart_id: String(carts[0].cart_id),
        user_id: String(carts[0].user_id),
        store_id: String(carts[0].store_id),
      };
    }

    // Match checkout_cart RPC (0017_checkout_approved_promotions.sql):
    // prefer the most recently updated cart that actually contains items.
    const cartIds = carts.map((row) => String(row.cart_id));
    const { data: itemRows } = await supabaseServer
      .from("cart_items")
      .select("cart_id")
      .in("cart_id", cartIds)
      .eq("store_id", storeId)
      .limit(50);

    const populatedCartIds = new Set(
      (itemRows ?? []).map((row) => String(row.cart_id)),
    );
    const chosen =
      carts.find((row) => populatedCartIds.has(String(row.cart_id))) ??
      carts[0];

    return {
      cart_id: String(chosen.cart_id),
      user_id: String(chosen.user_id),
      store_id: String(chosen.store_id),
    };
  }

  async createCart(userId: string, storeId: string): Promise<CartRow> {
    const { data, error } = await supabaseServer
      .from("carts")
      .insert({ user_id: userId, store_id: storeId })
      .select("cart_id,user_id,store_id")
      .single();

    if (error) {
      throw new Error(error.message);
    }

    return data as CartRow;
  }

  async listCartItemsWithProduct(
    cartId: string,
    storeId: string,
  ): Promise<CartItemWithProductRow[]> {
    const { data, error } = await supabaseServer
      .from("cart_items")
      .select(
        "cart_item_id,cart_id,product_id,quantity,note,products(name,image_url,unit)",
      )
      .eq("cart_id", cartId)
      .eq("store_id", storeId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []) as CartItemWithProductRow[];
  }

  async listPrimarySellableBatchMap(
    productIds: string[],
    storeId: string,
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (productIds.length === 0) {
      return map;
    }

    try {
      const { data, error } = await supabaseServer
        .from("batches")
        .select(
          "batch_id,product_id,status,expire_date,inventory(quantity_available)",
        )
        .in("product_id", productIds)
        .eq("store_id", storeId)
        .eq("inventory.store_id", storeId)
        .order("expire_date", { ascending: true });

      if (error) {
        return map;
      }

      for (const batch of data ?? []) {
        const productId = batch.product_id ? String(batch.product_id) : "";
        if (!productId || map.has(productId)) continue;
        const entries = Array.isArray(batch.inventory)
          ? batch.inventory
          : batch.inventory
            ? [batch.inventory]
            : [];
        const available = entries.reduce((sum: number, row) => {
          const qty = Number(
            (row as { quantity_available?: unknown }).quantity_available ?? 0,
          );
          return sum + (Number.isFinite(qty) ? Math.max(0, qty) : 0);
        }, 0);
        if (!isSellableBatch(batch.status, batch.expire_date, available)) {
          continue;
        }
        map.set(productId, String(batch.batch_id));
      }
    } catch {
      return map;
    }

    return map;
  }

  async listActivePercentagePromotions(
    productIds: string[],
    storeId: string,
  ): Promise<
    Array<{
      product_id: string;
      scope: string;
      batch_id: string | null;
      discount_value: number;
    }>
  > {
    if (productIds.length === 0) {
      return [];
    }

    try {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabaseServer
        .from("promotions")
        .select("product_id,scope,batch_id,discount_value")
        .eq("store_id", storeId)
        .in("product_id", productIds)
        .eq("status", "active")
        .eq("discount_type", "percentage")
        .lte("start_at", nowIso)
        .gt("end_at", nowIso);

      if (error) {
        return [];
      }

      return (data ?? []).map((row) => ({
        product_id: String(row.product_id),
        scope: String(row.scope ?? "product"),
        batch_id: row.batch_id ? String(row.batch_id) : null,
        discount_value: Number(row.discount_value ?? 0),
      }));
    } catch {
      return [];
    }
  }

  async listLatestPriceRows(
    productIds: string[],
    storeId: string,
  ): Promise<Array<{ product_id: string; price: number }>> {
    if (productIds.length === 0) {
      return [];
    }

    const { data: batchData, error: batchError } = await supabaseServer
      .from("batches")
      .select("batch_id,product_id")
      .in("product_id", productIds)
      .eq("store_id", storeId);

    if (batchError) {
      throw new Error(batchError.message);
    }

    const batchToProductMap = new Map<string, string>();
    const batchIds = Array.from(
      new Set(
        (batchData ?? [])
          .map((row) => {
            const batchId = String(row.batch_id);
            batchToProductMap.set(batchId, String(row.product_id));
            return batchId;
          })
          .filter(Boolean),
      ),
    );

    if (batchIds.length === 0) {
      return [];
    }

    const { data, error } = await supabaseServer
      .from("prices")
      .select("batch_id,price,date")
      .in("batch_id", batchIds)
      .eq("store_id", storeId)
      .order("date", { ascending: false });

    if (error) {
      throw new Error(error.message);
    }

    const latestRows = new Map<string, { product_id: string; price: number }>();

    (data ?? []).forEach((row) => {
      const productId = batchToProductMap.get(String(row.batch_id));
      if (!productId || latestRows.has(productId)) {
        return;
      }

      latestRows.set(productId, {
        product_id: productId,
        price: Number(row.price),
      });
    });

    return Array.from(latestRows.values());
  }

  async listBatchIdsByProduct(
    productId: string,
    storeId: string,
  ): Promise<string[]> {
    const { data, error } = await supabaseServer
      .from("batches")
      .select("batch_id,status,expire_date")
      .eq("product_id", productId)
      .eq("store_id", storeId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? [])
      .filter((row) => isSellableBatch(row.status, row.expire_date, 1))
      .map((row) => String(row.batch_id));
  }

  async listInventoryByBatchIds(
    batchIds: string[],
    storeId: string,
  ): Promise<number[]> {
    if (batchIds.length === 0) {
      return [];
    }

    const { data, error } = await supabaseServer
      .from("inventory")
      .select("quantity_available")
      .in("batch_id", batchIds)
      .eq("store_id", storeId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row) => Number(row.quantity_available ?? 0));
  }

  async findProductById(
    productId: string,
    storeId: string,
  ): Promise<{ product_id: string } | null> {
    const { data, error } = await supabaseServer
      .from("products")
      .select("product_id")
      .eq("product_id", productId)
      .eq("store_id", storeId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return (data as { product_id: string } | null) ?? null;
  }

  async findCartItemByProduct(
    cartId: string,
    productId: string,
  ): Promise<CartItemRow | null> {
    const { data, error } = await supabaseServer
      .from("cart_items")
      .select("cart_item_id,quantity")
      .eq("cart_id", cartId)
      .eq("product_id", productId)
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) {
      throw new Error(error.message);
    }

    const row = (data ?? [])[0] as CartItemRow | undefined;
    return row ?? null;
  }

  async findCartItemById(
    cartId: string,
    cartItemId: string,
  ): Promise<{ cart_item_id: string } | null> {
    const { data, error } = await supabaseServer
      .from("cart_items")
      .select("cart_item_id")
      .eq("cart_id", cartId)
      .eq("cart_item_id", cartItemId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return (data as { cart_item_id: string } | null) ?? null;
  }

  async insertCartItem(input: {
    cartId: string;
    productId: string;
    quantity: number;
    storeId: string;
  }): Promise<void> {
    const { error } = await supabaseServer.from("cart_items").insert({
      cart_id: input.cartId,
      product_id: input.productId,
      quantity: input.quantity,
      store_id: input.storeId,
    });

    if (error) {
      throw new Error(error.message);
    }
  }

  async updateCartItemQuantity(
    cartItemId: string,
    quantity: number,
  ): Promise<void> {
    const { error } = await supabaseServer
      .from("cart_items")
      .update({ quantity })
      .eq("cart_item_id", cartItemId);

    if (error) {
      throw new Error(error.message);
    }
  }

  async deleteCartItemByProduct(
    cartId: string,
    productId: string,
  ): Promise<void> {
    const { error } = await supabaseServer
      .from("cart_items")
      .delete()
      .eq("cart_id", cartId)
      .eq("product_id", productId);

    if (error) {
      throw new Error(error.message);
    }
  }

  async updateCartItemNote(
    cartItemId: string,
    note: string | null,
  ): Promise<void> {
    const { error } = await supabaseServer
      .from("cart_items")
      .update({ note })
      .eq("cart_item_id", cartItemId);

    if (error) {
      throw new Error(error.message);
    }
  }
}
