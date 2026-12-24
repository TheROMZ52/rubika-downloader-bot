"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { cleanFileName, isPublicAddress, platformName } = require("../lib/media");

test("blocks private and reserved IPv4 addresses", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.20.1.1", "192.168.1.1", "169.254.1.1", "192.0.2.5"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test("accepts public IP addresses and rejects non-global IPv6", () => {
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("2001:4860:4860::8888"), true);
  assert.equal(isPublicAddress("::1"), false);
  assert.equal(isPublicAddress("fe80::1"), false);
});

test("recognizes social-media page hosts", () => {
  assert.equal(platformName("www.instagram.com"), "اینستاگرام");
  assert.equal(platformName("m.youtube.com"), "یوتیوب");
  assert.equal(platformName("vm.tiktok.com"), "تیک‌تاک");
  assert.equal(platformName("example.com"), null);
});

test("sanitizes downloaded filenames", () => {
  assert.equal(cleanFileName("../../clip.mp4"), "clip.mp4");
  assert.equal(cleanFileName(""), "download.bin");
});
