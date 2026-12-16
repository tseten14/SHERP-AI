#include <iostream>
#include <vector>
#include "ozz/animation/runtime/animation.h"
#include "ozz/animation/runtime/sampling_job.h"
#include "ozz/animation/runtime/skeleton.h"
#include "ozz/base/io/archive.h"
#include "ozz/base/io/stream.h"
#include "ozz/base/maths/soa_transform.h"

template<class Asset>
bool Load(const char* path, Asset& asset) {
  ozz::io::File stream(path, "rb");
  if (!stream.opened()) return false;
  ozz::io::IArchive archive(&stream);
  if (!archive.TestTag<Asset>()) return false;
  archive >> asset;
  return true;
}

int main(int argc, char** argv) {
  ozz::animation::Skeleton skeleton;
  ozz::animation::Animation animation;
  if (argc != 3 || !Load(argv[1], skeleton) || !Load(argv[2], animation)) return 1;
  if (animation.num_tracks() != skeleton.num_joints()) return 2;
  std::vector<ozz::math::SoaTransform> pose(skeleton.num_soa_joints());
  ozz::animation::SamplingJob::Context context(skeleton.num_joints());
  ozz::animation::SamplingJob job;
  job.context = &context;
  job.animation = &animation;
  job.ratio = 0.5f;
  job.output = ozz::make_span(pose);
  if (!job.Run()) return 3;
  std::cout << skeleton.num_joints() << " joints sampled at clip midpoint\n";
}
