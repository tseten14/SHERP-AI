-- Run as startup.lua in a disposable upstream editor directory.
runProcess(function()
    for i = 1, 30 do update() end
    LoadModel(script_dir() .. "vehicle_test.wiscene")
    local count = #GetScene().Component_GetObjectArray()
    local samples = {}
    for frame = 1, 180 do
        update()
        if frame > 60 then
            table.insert(samples, getDeltaTime() * 1000)
        end
    end
    table.sort(samples)
    local report = string.format("objects=%d frames=%d median_ms=%.3f p95_ms=%.3f", count, #samples, samples[60], samples[114])
    backlog_post(report)
    local file = io.open(script_dir() .. "benchmark.txt", "w")
    if file then file:write(report); file:close() end
    application.Exit()
end)
