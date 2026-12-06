import { afterEach, expect, jest, test } from "@jest/globals";
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {},
}));
afterEach(() => jest.restoreAllMocks());

test("saving a personal queue selection invalidates the subscriber list after the write", async () => {
    const { userService } =
        await import("../../../service/user/UserService.js");
    const trace = [],
        queues = [{ code: "3.1" }];
    const setQueues = jest.fn(async () => trace.push("write"));

    jest.spyOn(userService, "getUserById").mockResolvedValue({ setQueues });
    jest.spyOn(userService, "_deleteRedisKey").mockImplementation(async () =>
        trace.push("queues-cache"),
    );
    jest.spyOn(userService, "_invalidateUsers").mockImplementation(async () =>
        trace.push("subscribers-cache"),
    );
    await userService.addUsersQueues("42", queues);
    expect(setQueues).toHaveBeenCalledWith(queues);
    expect(trace).toEqual(["write", "queues-cache", "subscribers-cache"]);
});
