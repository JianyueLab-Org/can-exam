/**
 * 配图的永久删除：哪张能删、什么时候删。
 *
 * can-api 不删还存在题上的图（409 `image_in_use`），所以已经存进题里的图要先
 * 保存、再删；这次编辑里刚传的图可以当场删。
 */

/** 题和草稿都满足的形状：只看图。 */
interface ImageHolder {
  imageUrl: string;
  options: { imageUrl: string }[];
}

/** can-api 的 `imageKey` 生成的对象键。 */
const KEY =
  /^exam\/\d{4}\/(0[1-9]|1[0-2])\/[A-Za-z0-9_-]{22}\.(png|jpg|gif|webp)$/;

/** 图片地址对应的对象键。不是本站上传的图返回 null，也就不提供永久删除。 */
export function imageKey(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { protocol, pathname, search, hash } = new URL(url);
  if (!/^https?:$/.test(protocol) || search || hash) return null;
  const key = pathname.slice(1);
  return KEY.test(key) ? key : null;
}

/** 这张图在题上出现几次，题干和选项都算。 */
function uses(key: string, holder: ImageHolder): number {
  return [holder, ...holder.options].filter(
    (item) => imageKey(item.imageUrl) === key,
  ).length;
}

/**
 * - `now`：没存进题里，当场删。
 * - `onSave`：存在题上，保存成功之后删。
 * - `shared`：草稿里别处还在用。只从这一处拿掉，保存后没人用了才删。
 */
export type DeletionPlan = "now" | "onSave" | "shared";

export function deletionPlan(
  key: string,
  draft: ImageHolder,
  stored: ImageHolder | undefined,
): DeletionPlan {
  if (uses(key, draft) > 1) return "shared";
  return stored && uses(key, stored) > 0 ? "onSave" : "now";
}

/** 队列里真正要删的：去掉重复的，去掉草稿里还在用的。 */
export function deletableKeys(
  queue: readonly string[],
  draft: ImageHolder,
): string[] {
  return [...new Set(queue)].filter((key) => uses(key, draft) === 0);
}

/**
 * 没有等到 can-api 的答复：网络断了、本站转发超时、或者中间的代理答了个没有错误
 * 码的状态。图可能已经删了。再删一次是安全的，删已经没有的图也算成功。
 */
export function deletionUnconfirmed(error: unknown): boolean {
  const code = (error as { error?: string } | null | undefined)?.error;
  return !code || code === "upstream_unreachable" || /^\d+$/.test(code);
}

/**
 * can-api 拒绝保存引着已删图片的题（409 `image_deleted`）时的文案键，其他错误返回
 * null。在编辑框里直接改草稿；从列表复制或启用时，要先去编辑那道题。
 */
export function deletedImageKey(
  error: unknown,
  editing: boolean,
): string | null {
  const code = (error as { error?: string } | null | undefined)?.error;
  if (code !== "image_deleted") return null;
  return editing
    ? "admin.questions.imageGone"
    : "admin.questions.imageGoneList";
}

export interface FailedDeletion {
  key: string;
  error: unknown;
}

/** 每一张都试，返回没删掉的。一张失败不影响其他的。 */
export async function deleteImages(
  keys: readonly string[],
  send: (key: string) => Promise<unknown>,
): Promise<FailedDeletion[]> {
  const results = await Promise.allSettled(keys.map((key) => send(key)));
  return results.flatMap((result, index) =>
    result.status === "rejected"
      ? [{ key: keys[index], error: result.reason }]
      : [],
  );
}
