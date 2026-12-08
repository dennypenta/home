vim.api.nvim_create_user_command("PiRange", function(opts)
  local path = vim.api.nvim_buf_get_name(0)
  if path == "" or vim.bo.buftype ~= "" then
    vim.notify("PiRange requires a file buffer", vim.log.levels.ERROR)
    return
  end
  if path:find("%s") then
    vim.notify("Pi range references do not support whitespace in paths", vim.log.levels.ERROR)
    return
  end
  local reference = string.format("@%s#%d-%d", path, opts.line1, opts.line2)
  vim.fn.setreg("+", reference)
  vim.notify("Copied: " .. reference)
end, { range = true, desc = "Copy file and inclusive line range for Pi" })

vim.keymap.set("x", "ay", ":PiRange<CR>", { silent = true, desc = "Agent yank: copy Pi range reference" })

