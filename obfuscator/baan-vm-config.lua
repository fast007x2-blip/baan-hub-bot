return {
    LuaVersion = "LuaU",
    VarNamePrefix = "",
    NameGenerator = "MangledShuffled",
    PrettyPrint = false,
    Seed = 0,
    Steps = {
        { Name = "Vmify", Settings = {} },
        { Name = "EncryptStrings", Settings = { HoistVmStrings = true } },
        { Name = "AntiTamper", Settings = { UseDebug = false } },
        { Name = "ConstantArray", Settings = { Threshold = 1, StringsOnly = true, Shuffle = true, Rotate = true } },
    },
}
