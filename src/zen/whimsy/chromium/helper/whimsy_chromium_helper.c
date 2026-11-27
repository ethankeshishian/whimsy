/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Chromium spike: the CEF helper process (GPU, renderer, network, and
// the other utility processes). It loads the framework the way CEF's own
// helpers do (three levels up, next to the helper bundles) and hands the
// process to cef_execute_process. Built by build_helper.sh, outside the tree.

#include <dlfcn.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "include/capi/cef_app_capi.h"
#include "include/cef_api_hash.h"

int main(int argc, char** argv) {
  char exe[PATH_MAX];
  uint32_t size = sizeof(exe);
  if (_NSGetExecutablePath(exe, &size) != 0) {
    return 1;
  }
  char real[PATH_MAX];
  if (!realpath(exe, real)) {
    return 1;
  }
  // .../Frameworks/X Helper.app/Contents/MacOS/X Helper
  char* p = real + strlen(real);
  for (int i = 0; i < 4 && p > real; i++) {
    do {
      p--;
    } while (p > real && *p != '/');
  }
  *p = 0;
  char lib[PATH_MAX];
  snprintf(lib, sizeof(lib),
           "%s/Chromium Embedded Framework.framework/Chromium Embedded "
           "Framework",
           real);
  void* handle = dlopen(lib, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
  if (!handle) {
    fprintf(stderr, "whimsy-chromium-helper: dlopen failed: %s\n", dlerror());
    return 1;
  }
  const char* (*apiHash)(int, int) =
      (const char* (*)(int, int))dlsym(handle, "cef_api_hash");
  int (*executeProcess)(const cef_main_args_t*, cef_app_t*, void*) =
      (int (*)(const cef_main_args_t*, cef_app_t*, void*))dlsym(
          handle, "cef_execute_process");
  if (!apiHash || !executeProcess) {
    return 1;
  }
  apiHash(CEF_API_VERSION, 0);
  cef_main_args_t args = {argc, argv};
  return executeProcess(&args, NULL, NULL);
}
